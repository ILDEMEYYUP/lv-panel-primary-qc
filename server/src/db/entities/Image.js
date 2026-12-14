import { EntitySchema } from 'typeorm';

// Görselin yaşam döngüsü. Onay bekleyenler kuyruğu ve arayüzdeki rozet buna dayanır.
// uploaded  → dosya alındı, henüz okunmadı
// extracted → alanlar görselden okundu, operatör onayı bekliyor
// reviewed  → operatör onayladı/düzeltti, değerler cihaz kaydına yazıldı
export const IMAGE_STATUS = Object.freeze({
  UPLOADED: 'uploaded',
  EXTRACTED: 'extracted',
  REVIEWED: 'reviewed',
});

// Operatörün henüz onaylamadığı görseller: onay bekleyenler kuyruğu.
export const PENDING_STATUSES = Object.freeze([IMAGE_STATUS.UPLOADED, IMAGE_STATUS.EXTRACTED]);

const statusList = Object.values(IMAGE_STATUS).map((s) => `'${s}'`).join(', ');

export const Image = new EntitySchema({
  name: 'Image',
  tableName: 'images',
  columns: {
    id: { type: 'uniqueidentifier', primary: true },
    orderId: { type: 'int', nullable: true },
    panelId: { type: 'int', nullable: true },
    // Onaylanınca fotoğrafın bağlandığı cihaz
    deviceId: { type: 'int', nullable: true },
    deviceType: { type: 'nvarchar', length: 40 },
    // Fotoğrafın çekildiği yüz: ön yüz / yan yüz / etiket
    face: { type: 'nvarchar', length: 20, nullable: true },
    status: { type: 'nvarchar', length: 20 },
    // Photos chosen together in one upload (front, back, side of one breaker share it). Lets an ID No read
    // on one of them stand in for the others (services/batchInference.js).
    uploadBatch: { type: 'uniqueidentifier', nullable: true },

    // Diskte saklanan dosya (WebP)
    fileName: { type: 'nvarchar', length: 100 },
    mimeType: { type: 'nvarchar', length: 50 },
    fileSize: { type: 'int' },
    fileWidth: { type: 'int' },
    fileHeight: { type: 'int' },

    // Kullanıcının yüklediği orijinal dosya
    originalName: { type: 'nvarchar', length: 255 },
    originalMimeType: { type: 'nvarchar', length: 50 },
    originalSize: { type: 'int' },
    // Orijinal dosyanın içerik özeti (aynı fotoğrafın tekrar yüklenmesini bulmak için) ve
    // upload klasörüne göre yolu. Görsel okuma WebP değil orijinal üzerinde çalışır: saha fotoğrafları
    // zaten bir kez sıkıştırılmış, ikinci kayıplı sıkıştırma O/0 gibi ayrımları zorlaştırır.
    sha256: { type: 'char', length: 64, nullable: true },
    originalPath: { type: 'nvarchar', length: 500, nullable: true },

    // Kalite kontrol metrikleri (orijinal görsel üzerinden)
    width: { type: 'int' },
    height: { type: 'int' },
    brightness: { type: 'float' },
    sharpness: { type: 'float' },

    createdAt: { type: 'datetime2', createDate: true },
  },
  indices: [
    { name: 'IX_images_deviceType', columns: ['deviceType'] },
    { name: 'IX_images_panelId', columns: ['panelId'] },
    { name: 'IX_images_deviceId', columns: ['deviceId'] },
    { name: 'IX_images_sha256', columns: ['sha256'] },
    { name: 'IX_images_status', columns: ['status'] },
    { name: 'IX_images_uploadBatch', columns: ['uploadBatch'] },
  ],
  checks: [{ name: 'CK_images_status', expression: `"status" IN (${statusList})` }],
  relations: {
    order: { type: 'many-to-one', target: 'Order', joinColumn: { name: 'orderId' }, onDelete: 'NO ACTION' },
    panel: { type: 'many-to-one', target: 'Panel', joinColumn: { name: 'panelId' }, onDelete: 'NO ACTION' },
    device: {
      type: 'many-to-one',
      target: 'Device',
      inverseSide: 'images',
      joinColumn: { name: 'deviceId' },
      onDelete: 'NO ACTION',
    },
    fields: { type: 'one-to-many', target: 'ImageField', inverseSide: 'image', cascade: ['insert'] },
  },
});
