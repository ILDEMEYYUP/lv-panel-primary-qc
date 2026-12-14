import { EntitySchema } from 'typeorm';
import { booleanTransformer } from '../transformers.js';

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
    // Modelin kendi 0–1 güveni: skorun sinyallerinden biri, yalnızca sunucuda kalır (API'den dönmez).
    confidence: { type: 'float', nullable: true },
    // Arayüzde gösterilen 0-100 skor ve düşük skorun sebebi ("Format beklenen desene uymuyor: OE/ + 12 rakam")
    score: { type: 'int', nullable: true },
    note: { type: 'nvarchar', length: 300, nullable: true },
    // İkinci okuyucunun (OCR) bu alan için okuduğu değer, denetim ve hata ayıklama için. Skoru etkileyen
    // karşılaştırmanın girdisidir; OCR yoksa ya da bir şey bulamadıysa null. API'den dönmez.
    ocrValue: { type: 'nvarchar', length: 500, nullable: true },
    // The value was not read on this photo but taken from another photo of the same upload batch.
    inferred: { type: 'bit', default: false, transformer: booleanTransformer },
    // Operatör onayı: pending → approved / corrected / skipped
    reviewStatus: { type: 'nvarchar', length: 20, default: 'pending' },
    reviewedValue: { type: 'nvarchar', length: 500, nullable: true },
    reviewedBy: { type: 'nvarchar', length: 100, nullable: true },
    reviewedAt: { type: 'datetime2', nullable: true },
  },
  uniques: [{ name: 'UQ_image_fields_image_key', columns: ['imageId', 'key'] }],
  indices: [
    { name: 'IX_image_fields_key_value', columns: ['key', 'value'] },
    { name: 'IX_image_fields_reviewStatus', columns: ['reviewStatus'] },
  ],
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
