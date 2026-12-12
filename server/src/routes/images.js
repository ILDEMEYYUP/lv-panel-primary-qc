import { createHash, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { IMAGE_STATUS } from '../db/entities/Image.js';
import { emptyFields, isDeviceType, listDeviceTypes } from '../devices/deviceTypes.js';
import { HttpError } from '../errors.js';
import { singleImage } from '../middleware/upload.js';
import * as imageRepository from '../repositories/imageRepository.js';
import { convertToWebp } from '../services/imageConverter.js';
import { assertImageQuality } from '../services/imageQuality.js';
import { deleteImageFile, imageFilePath, saveImageFile, saveOriginalFile } from '../services/imageStore.js';

export const router = Router();

router.get('/device-types', (req, res) => {
  res.json(listDeviceTypes());
});

// multipart/form-data: image (dosya), deviceType (zorunlu), orderNo, panelNo (opsiyonel)
router.post('/images', singleImage('image'), async (req, res) => {
  const { deviceType } = req.body;
  if (!isDeviceType(deviceType)) {
    const allowed = listDeviceTypes().map((t) => t.key).join(', ');
    throw new HttpError(400, 'INVALID_DEVICE_TYPE', `deviceType must be one of : ${allowed}`);
  }
  const orderNo = req.body.orderNo?.trim() || null;
  const panelNo = req.body.panelNo?.trim() || null;
  if (panelNo && !orderNo) {
    throw new HttpError(400, 'ORDER_NO_REQUIRED', 'A panel number cannot be recorded without an order number.');
  }

  // Karanlık, bulanık vb. görseller diske yazılmadan ve OCR'a gitmeden burada reddedilir.
  const quality = await assertImageQuality(req.file.buffer);

  // WebP yalnızca saklama/görüntüleme içindir; OCR originalPath'teki dönüştürülmemiş dosyayı okur.
  const webp = await convertToWebp(req.file.buffer);

  const id = randomUUID();
  const written = [];

  let record;
  try {
    const fileName = await saveImageFile(id, webp.buffer, webp.ext);
    written.push(fileName);
    const originalPath = await saveOriginalFile(id, req.file.buffer, req.file.detected.ext);
    written.push(originalPath);

    record = await imageRepository.create({
      id,
      orderNo,
      panelNo,
      deviceType,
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

  res.status(201).json(toResponse(record));
});

router.get('/images/:id', async (req, res) => {
  const record = await findOrThrow(req.params.id);
  res.json(toResponse(record));
});

router.get('/images/:id/file', async (req, res) => {
  const record = await findOrThrow(req.params.id);
  res.type(record.file.mimeType).sendFile(imageFilePath(record.file.name));
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findOrThrow(id) {
  // Geçersiz GUID SQL Server'da dönüşüm hatası verir; sorguya gitmeden 404 dönülür.
  const record = UUID_PATTERN.test(id) ? await imageRepository.findById(id) : null;
  if (!record) throw new HttpError(404, 'NOT_FOUND', 'Image does not found.');
  return record;
}

function toResponse({ file: { name, ...file }, ...record }) {
  return { ...record, file: { ...file, url: `/api/images/${record.id}/file` } };
}
