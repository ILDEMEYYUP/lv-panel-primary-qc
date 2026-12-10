import { EntitySchema } from 'typeorm';

export const Image = new EntitySchema({
  name: 'Image',
  tableName: 'images',
  columns: {
    id: { type: 'uniqueidentifier', primary: true },
    orderId: { type: 'int', nullable: true },
    panelId: { type: 'int', nullable: true },
    deviceType: { type: 'nvarchar', length: 40 },
    status: { type: 'nvarchar', length: 20 },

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
  ],
  relations: {
    order: { type: 'many-to-one', target: 'Order', joinColumn: { name: 'orderId' }, onDelete: 'NO ACTION' },
    panel: { type: 'many-to-one', target: 'Panel', joinColumn: { name: 'panelId' }, onDelete: 'NO ACTION' },
    fields: { type: 'one-to-many', target: 'ImageField', inverseSide: 'image', cascade: ['insert'] },
  },
});
