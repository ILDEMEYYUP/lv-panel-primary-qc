import { EntitySchema } from 'typeorm';

// Görselden okunan her alan ayrı satırdır (cihaz türleri farklı alanlara sahip).
// (key, value) indeksi seri numarası gibi alanlarla aramayı hızlandırır.
export const ImageField = new EntitySchema({
  name: 'ImageField',
  tableName: 'image_fields',
  columns: {
    id: { type: 'int', primary: true, generated: 'increment' },
    imageId: { type: 'uniqueidentifier' },
    key: { type: 'nvarchar', length: 50 },
    value: { type: 'nvarchar', length: 500, nullable: true },
    confidence: { type: 'float', nullable: true },
  },
  uniques: [{ name: 'UQ_image_fields_image_key', columns: ['imageId', 'key'] }],
  indices: [{ name: 'IX_image_fields_key_value', columns: ['key', 'value'] }],
  relations: {
    image: {
      type: 'many-to-one',
      target: 'Image',
      inverseSide: 'fields',
      joinColumn: { name: 'imageId' },
      onDelete: 'CASCADE',
    },
  },
});
