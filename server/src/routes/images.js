import { createHash, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { IMAGE_STATUS } from '../db/entities/Image.js';
import { emptyFields, isDeviceType, listDeviceTypes } from '../devices/deviceTypes.js';
import { HttpError, isOrderNo, isUuid, parseLimit } from '../errors.js';
import { extractImage } from '../extraction/extract.js';
import { singleImage } from '../middleware/upload.js';
import * as imageRepository from '../repositories/imageRepository.js';
import * as orderRepository from '../repositories/orderRepository.js';
import { confirmLabelPanel, moveImage, removeImage, reviewImage } from '../services/imageActions.js';
import { convertToWebp } from '../services/imageConverter.js';
import { inferBatchMergeKey } from '../services/batchInference.js';
import { assertImageQuality } from '../services/imageQuality.js';
import { deleteImageFile, imageFilePath, saveImageFile, saveOriginalFile } from '../services/imageStore.js';

export const router = Router();

router.get('/device-types', (req, res) => {
  res.json(listDeviceTypes());
});

// multipart/form-data: image (dosya), deviceType (zorunlu), orderNo, panelNo (opsiyonel).
// Sipariş ve pano önceden kayıtlı olmalıdır; yükleme kayıt açmaz (yanlış yazılmış bir numara sessizce
// yeni sipariş oluşturmasın). Kayıttan sonra alanlar görselden okunur (extraction/). Okuma yüklemeyi
// asla başarısız yapmaz: başarısızsa görsel "uploaded" kalır ve cevaptaki extraction sebebi söyler.
router.post('/images', singleImage('image'), async (req, res) => {
  const { deviceType } = req.body;
  if (!isDeviceType(deviceType)) {
    const allowed = listDeviceTypes().map((t) => t.key).join(', ');
    throw new HttpError(400, 'INVALID_DEVICE_TYPE', `deviceType must be one of : ${allowed}`);
  }
  const orderNo = req.body.orderNo?.trim() || null;
  const panelNo = req.body.panelNo?.trim() || null;
  // uploadBatch: the same id on photos chosen together (services/batchInference.js).
  const uploadBatch = req.body.uploadBatch?.trim().toLowerCase() || null;
  if (uploadBatch && !isUuid(uploadBatch)) {
    throw new HttpError(400, 'INVALID_UPLOAD_BATCH', 'uploadBatch must be a UUID.', { field: 'uploadBatch' });
  }
  if (panelNo && !orderNo) {
    throw new HttpError(400, 'ORDER_NO_REQUIRED', 'A panel number cannot be recorded without an order number.');
  }
  if (orderNo && !isOrderNo(orderNo)) {
    throw new HttpError(400, 'INVALID_ORDER_NO', 'orderNo must be 7024 followed by 6 digits.', { field: 'orderNo' });
  }
  const { order, panel } = await orderRepository.findUploadTarget(orderNo, panelNo);
  if (orderNo && !order) {
    throw new HttpError(404, 'ORDER_NOT_FOUND', `Order ${orderNo} is not registered.`, { orderNo });
  }
  if (panelNo && !panel) {
    throw new HttpError(404, 'PANEL_NOT_FOUND', `Panel ${panelNo} is not registered in order ${orderNo}.`, {
      orderNo,
      panelNo,
    });
  }

  // Karanlık, bulanık vb. görseller diske yazılmadan ve modele gitmeden burada reddedilir.
  const quality = await assertImageQuality(req.file.buffer);

  // WebP yalnızca saklama/görüntüleme içindir; görsel okuma originalPath'teki dönüştürülmemiş dosyayı kullanır.
  const webp = await convertToWebp(req.file.buffer);

  const id = randomUUID();
  const written = [];

  let record;
  let originalPath;
  try {
    const fileName = await saveImageFile(id, webp.buffer, webp.ext);
    written.push(fileName);
    originalPath = await saveOriginalFile(id, req.file.buffer, req.file.detected.ext);
    written.push(originalPath);

    record = await imageRepository.create({
      id,
      orderId: order?.id ?? null,
      panelId: panel?.id ?? null,
      deviceType,
      uploadBatch,
      status: IMAGE_STATUS.UPLOADED,
      fileName,
      mimeType: webp.mimeType,
      fileSize: webp.size,
      fileWidth: webp.width,
      fileHeight: webp.height,
      originalName: req.file.originalname,
      originalMimeType: req.file.detected.mimeType,
      originalSize: req.file.size,
      originalPath,
      sha256: createHash('sha256').update(req.file.buffer).digest('hex'),
      ...quality,
      fields: emptyFields(deviceType),
    });
  } catch (err) {
    // Veritabanına yazılamayan kaydın dosyaları diskte sahipsiz kalmasın.
    await Promise.all(written.map(deleteImageFile));
    throw err;
  }

  const extraction = await extractImage({ ...record, originalPath });
  if (extraction.status === 'extracted') {
    try {
      record = await imageRepository.saveExtraction(id, extraction.fields);
    } catch (err) {
      console.error('[extraction] could not save the extracted fields', err);
      extraction.status = 'failed';
      extraction.error = { code: 'EXTRACTION_FAILED', message: 'The extracted fields could not be saved.' };
    }
  }

  // A failed inference must not fail the upload: the photo is stored and read either way.
  if (uploadBatch) {
    try {
      await inferBatchMergeKey(uploadBatch, deviceType);
      record = await imageRepository.findById(id);
    } catch (err) {
      console.error('[batch] could not infer the merge key', err);
    }
  }

  res.status(201).json({ ...toImageResponse(record), extraction: extractionSummary(extraction) });
});

// Cevapta yalnızca sonuç ve sebep döner; alanlar zaten kaydın içindedir.
function extractionSummary({ status, error }) {
  return error ? { status, error } : { status };
}

// /images/:id'den önce tanımlanmalı, yoksa "pending" görsel id'si sanılır.
router.get('/images/pending', async (req, res) => {
  const limit = parseLimit(req.query.limit, { fallback: 100, max: 500 });
  const images = await imageRepository.listPending({ limit });
  res.json(images.map((image) => ({ ...image, file: { url: imageFileUrl(image.id) } })));
});

router.get('/images/pending/count', async (req, res) => {
  res.json({ count: await imageRepository.countPending() });
});

router.get('/images/:id', async (req, res) => {
  const record = await findOrThrow(req.params.id);
  res.json(toImageResponse(record));
});

// A photo waiting for review that should not have been uploaded: the record and its files are deleted.
// An approved photo is the evidence behind a device and is refused (409).
router.delete('/images/:id', async (req, res) => {
  await removeImage(req.params.id.toLowerCase());
  res.status(204).end();
});

// { orderNo, panelNo }: a photo waiting for review moves to that registered panel (e.g. the one its panel
// label names).
router.post('/images/:id/move', async (req, res) => {
  await moveImage(req.params.id.toLowerCase(), req.body);
  res.json(toImageResponse(await findOrThrow(req.params.id)));
});

// A panel label photo: the panel it was uploaded to is right, the order / panel number read from it is not.
router.post('/images/:id/confirm-panel', async (req, res) => {
  await confirmLabelPanel(req.params.id.toLowerCase());
  res.json(toImageResponse(await findOrThrow(req.params.id)));
});

// { fields }: approves a photo that is not of a device (the panel label) on its own; a device photo is approved
// through POST /devices/commit.
router.post('/images/:id/review', async (req, res) => {
  await reviewImage(req.params.id.toLowerCase(), req.body);
  res.json(toImageResponse(await findOrThrow(req.params.id)));
});

// A record whose file is gone from disk (deleted or a restored database without its uploads) answers 404,
// not 500. The content type is set only on the file itself, so the error stays JSON.
router.get('/images/:id/file', async (req, res) => {
  const record = await findOrThrow(req.params.id);
  try {
    await sendFile(res, imageFilePath(record.file.name), { headers: { 'Content-Type': record.file.mimeType } });
  } catch (err) {
    if (err.code !== 'ENOENT' || res.headersSent) throw err;
    console.warn(`[images] file of image ${record.id} is missing: ${record.file.name}`);
    throw new HttpError(404, 'IMAGE_FILE_NOT_FOUND', 'The image file is missing.', { imageId: record.id });
  }
});

function sendFile(res, filePath, options) {
  return new Promise((resolve, reject) => res.sendFile(filePath, options, (err) => (err ? reject(err) : resolve())));
}

async function findOrThrow(id) {
  const record = isUuid(id) ? await imageRepository.findById(id) : null;
  if (!record) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
  return record;
}

function imageFileUrl(id) {
  return `/api/images/${id}/file`;
}

// Diskteki dosya adı dışarı verilmez; yerine dosyanın adresi döner.
export function toImageResponse({ file: { name, ...file }, ...record }) {
  return { ...record, file: { ...file, url: imageFileUrl(record.id) } };
}
