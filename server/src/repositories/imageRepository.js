import { dataSource } from '../db/dataSource.js';
import { In } from 'typeorm';
import { IMAGE_STATUS, Image, PENDING_STATUSES } from '../db/entities/Image.js';
import { ImageField } from '../db/entities/ImageField.js';
import { Order } from '../db/entities/Order.js';
import { Panel } from '../db/entities/Panel.js';
import { DEVICE_TYPES } from '../devices/deviceTypes.js';

const UNIQUE_VIOLATION = new Set([2601, 2627]);

// Sipariş/pano bulunur ya da oluşturulur, görsel ve alanları tek transaction'da yazılır.
export async function create({ orderNo, panelNo, fields, ...image }) {
  const id = await dataSource.transaction(async (manager) => {
    const order = orderNo ? await findOrCreate(manager, Order, { orderNo }) : null;
    const panel = order && panelNo ? await findOrCreate(manager, Panel, { orderId: order.id, panelNo }) : null;

    await manager.getRepository(Image).save({
      ...image,
      orderId: order?.id ?? null,
      panelId: panel?.id ?? null,
      fields: fields.map(({ key, value, confidence, score, note }) => ({ key, value, confidence, score, note })),
    });
    return image.id;
  });
  return findById(id);
}

// Görselden okunan değerler yüklemede açılan alan satırlarına yazılır ve görsel onay beklemeye geçer.
export async function saveExtraction(id, fields) {
  await dataSource.transaction(async (manager) => {
    for (const { key, value, confidence, score, note } of fields) {
      await manager.update(ImageField, { imageId: id, key }, { value, confidence, score, note });
    }
    await manager.update(Image, id, { status: IMAGE_STATUS.EXTRACTED });
  });
  return findById(id);
}

export async function findById(id) {
  const image = await dataSource.getRepository(Image).findOne({
    where: { id },
    relations: { order: true, panel: true, fields: true },
  });
  return image ? toRecord(image) : null;
}

// Panonun görselleri en yenisi üstte; alanlar aynı sorgudaki join ile gelir.
export async function listByPanel(panelId) {
  const images = await dataSource.getRepository(Image).find({
    where: { panelId },
    relations: { order: true, panel: true, fields: true },
    order: { createdAt: 'DESC', fields: { id: 'ASC' } },
  });
  return images.map(toRecord);
}

// Onay bekleyenler: tüm siparişlerde, en yenisi üstte. Liste için alanlar gerekmez.
export async function listPending({ limit }) {
  const images = await dataSource.getRepository(Image).find({
    where: { status: In(PENDING_STATUSES) },
    relations: { order: true, panel: true },
    order: { createdAt: 'DESC' },
    take: limit,
  });
  return images.map(toSummary);
}

export function countPending() {
  return dataSource.getRepository(Image).countBy({ status: In(PENDING_STATUSES) });
}

// Aynı sipariş/pano için eşzamanlı iki yüklemede ikisi de insert'e girebilir;
// unique kısıtına takılan taraf kaydı tekrar okur.
async function findOrCreate(manager, entity, where) {
  const repo = manager.getRepository(entity);
  const existing = await repo.findOneBy(where);
  if (existing) return existing;
  try {
    return await repo.save(where);
  } catch (err) {
    if (UNIQUE_VIOLATION.has(err.number ?? err.driverError?.number)) return repo.findOneByOrFail(where);
    throw err;
  }
}

function toSummary(image) {
  return {
    // SQL Server uniqueidentifier değerlerini büyük harfle döndürür
    id: image.id.toLowerCase(),
    deviceType: image.deviceType,
    orderNo: image.order?.orderNo ?? null,
    panelNo: image.panel?.panelNo ?? null,
    status: image.status,
    original: { name: image.originalName, mimeType: image.originalMimeType, size: image.originalSize },
    createdAt: image.createdAt.toISOString(),
  };
}

function toRecord(image) {
  const definitions = DEVICE_TYPES[image.deviceType]?.fields ?? [];
  const stored = new Map(image.fields.map((f) => [f.key, f]));
  return {
    id: image.id.toLowerCase(),
    deviceType: image.deviceType,
    orderNo: image.order?.orderNo ?? null,
    panelNo: image.panel?.panelNo ?? null,
    status: image.status,
    deviceId: image.deviceId,
    file: {
      name: image.fileName,
      mimeType: image.mimeType,
      size: image.fileSize,
      width: image.fileWidth,
      height: image.fileHeight,
    },
    original: {
      name: image.originalName,
      mimeType: image.originalMimeType,
      size: image.originalSize,
    },
    quality: {
      width: image.width,
      height: image.height,
      brightness: image.brightness,
      sharpness: image.sharpness,
    },
    // confidence modelin ham öz değerlendirmesidir, dışarı verilmez; arayüz yalnızca score ve note görür.
    fields: definitions.map(({ key, label }) => ({
      key,
      label,
      value: stored.get(key)?.value ?? null,
      score: stored.get(key)?.score ?? null,
      note: stored.get(key)?.note ?? null,
      reviewStatus: stored.get(key)?.reviewStatus ?? 'pending',
      reviewedValue: stored.get(key)?.reviewedValue ?? null,
    })),
    labelMismatches: labelMismatches(image, stored),
    createdAt: image.createdAt.toISOString(),
  };
}

// Pano etiketinden okunan sipariş/pano no, görselin yüklendiği panoyla çelişebilir. Sessizce
// düzeltilmez: iki değer de döner, hangisinin doğru olduğuna operatör karar verir.
const LABEL_KEYS = { orderNo: (image) => image.order?.orderNo, panelNo: (image) => image.panel?.panelNo };

function labelMismatches(image, stored) {
  if (image.deviceType !== 'panel_label') return [];
  return Object.entries(LABEL_KEYS)
    .map(([key, selectedOf]) => ({ key, read: stored.get(key)?.value ?? null, selected: selectedOf(image) ?? null }))
    .filter(({ read, selected }) => read != null && selected != null && read !== selected);
}
