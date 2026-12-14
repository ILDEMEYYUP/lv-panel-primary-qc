import { dataSource } from '../db/dataSource.js';
import { IMAGE_STATUS, Image } from '../db/entities/Image.js';
import { ImageField } from '../db/entities/ImageField.js';
import { DEVICE_TYPES } from '../devices/deviceTypes.js';

export const INFERRED_SCORE = 30;
export const INFERRED_NOTE = 'Toplu yüklemeden çıkarıldı — doğrula';
const AMBIGUOUS_NOTE = 'Birlikte yüklenenlerde birden fazla ID No okundu — cihazı seç';

// Photos chosen together are usually one device seen from several sides (front, back, side label), but
// only some of them show the ID No. After every upload of a batch the batch is looked at again:
//  - exactly one distinct valid ID No read in the batch: photos without one (or with an invalid,
//    partial read) get it as a suggestion, score 30, flagged inferred. Nothing is approved automatically.
//  - more than one: no guess; suggestions made earlier in the batch are taken back.
//  - none: nothing to do.
// Re-evaluating the whole batch each time makes the result independent of the order photos are read in.
// Reviewed photos keep what the operator approved; their ID No still counts as read.
export async function inferBatchMergeKey(uploadBatch, deviceType) {
  const definition = DEVICE_TYPES[deviceType];
  const keyField = definition?.fields.find((f) => f.key === definition.mergeKey);
  if (!uploadBatch || !keyField) return;
  const valid = (value) => !keyField.pattern || new RegExp(keyField.pattern).test(value);

  await dataSource.transaction(async (manager) => {
    const images = await manager
      .getRepository(Image)
      .find({ where: { uploadBatch, deviceType }, relations: { fields: true } });
    const rows = images.map((image) => {
      const row = image.fields.find((f) => f.key === keyField.key);
      const ownValue = row?.value && !row.inferred ? normalize(row.value) : null;
      return { image, row, own: ownValue && valid(ownValue) ? ownValue : null };
    });
    const read = new Set(rows.map((r) => r.own).filter(Boolean));
    const id = read.size === 1 ? [...read][0] : null;

    for (const { image, row, own } of rows) {
      if (!row || own || image.status === IMAGE_STATUS.REVIEWED) continue;
      if (id) {
        if (row.inferred && row.value === id) continue;
        await manager.update(ImageField, row.id, { value: id, score: INFERRED_SCORE, note: INFERRED_NOTE, inferred: true });
      } else if (row.inferred) {
        await manager.update(ImageField, row.id, {
          value: null,
          score: 0,
          note: read.size > 1 ? AMBIGUOUS_NOTE : null,
          inferred: false,
        });
      }
    }
  });
}

function normalize(value) {
  return value.replace(/\s+/g, '').toUpperCase();
}
