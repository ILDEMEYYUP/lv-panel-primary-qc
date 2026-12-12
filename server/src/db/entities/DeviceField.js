import { EntitySchema } from 'typeorm';

// Cihazın onaylanmış alan değerleri; her alan için hangi fotoğraftan geldiği tutulur.
// (key, value) indeksi seri numarası ile aramayı hızlandırır.
export const DeviceField = new EntitySchema({
  name: 'DeviceField',
  tableName: 'device_fields',
  columns: {
    id: { type: 'int', primary: true, generated: 'increment' },
    deviceId: { type: 'int' },
    key: { type: 'nvarchar', length: 50 },
    value: { type: 'nvarchar', length: 500, nullable: true },
    sourceImageId: { type: 'uniqueidentifier', nullable: true },
  },
  uniques: [{ name: 'UQ_device_fields_device_key', columns: ['deviceId', 'key'] }],
  indices: [{ name: 'IX_device_fields_key_value', columns: ['key', 'value'] }],
  relations: {
    device: {
      type: 'many-to-one',
      target: 'Device',
      inverseSide: 'fields',
      joinColumn: { name: 'deviceId' },
      onDelete: 'CASCADE',
    },
    // SQL Server birden fazla cascade yoluna izin vermez; görsel silinirse kaynak bilgisi elle temizlenir.
    sourceImage: {
      type: 'many-to-one',
      target: 'Image',
      joinColumn: { name: 'sourceImageId' },
      onDelete: 'NO ACTION',
    },
  },
});
