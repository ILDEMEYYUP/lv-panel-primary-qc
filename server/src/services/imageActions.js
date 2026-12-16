import { dataSource } from '../db/dataSource.js';
import { IMAGE_STATUS, Image, PENDING_STATUSES } from '../db/entities/Image.js';
import { ImageField } from '../db/entities/ImageField.js';
import { Order } from '../db/entities/Order.js';
import { Panel } from '../db/entities/Panel.js';
import { DEVICE_TYPES } from '../devices/deviceTypes.js';
import { HttpError, isOrderNo, isUuid } from '../errors.js';
import { inferBatchMergeKey } from './batchInference.js';
import { recordReview } from './deviceCommit.js';
import { deleteImageFile } from './imageStore.js';

const MAX_FIELD_LENGTH = 500;

// What the operator can do with a photo besides approving it as a device. Only a photo still waiting for review
// is removed or moved: an approved one is the evidence behind a device record and stays where it is.

// A wrongly uploaded photo leaves the queue for good: the record, its fields and both files are deleted.
// Suggestions it gave the rest of its upload batch (an ID No read only on it) are taken back.
export async function removeImage(id) {
  const image = await dataSource.transaction(async (manager) => {
    const found = await lockPending(manager, id, 'removed');
    await manager.delete(Image, found.id);
    return found;
  });
  await Promise.all([image.fileName, image.originalPath].filter(Boolean).map(deleteImageFile));
  await reconsiderBatch(image);
}

// The photo was uploaded to the wrong panel (its panel label says another one): it moves to that panel, still
// waiting for review. It leaves its upload batch, whose photos stay in the old panel.
export async function moveImage(id, body) {
  const { orderNo, panelNo } = parseTarget(body);
  const image = await dataSource.transaction(async (manager) => {
    const found = await lockPending(manager, id, 'moved');
    const order = await manager.getRepository(Order).findOneBy({ orderNo });
    if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', `Order ${orderNo} is not registered.`, { orderNo });
    const panel = await manager.getRepository(Panel).findOneBy({ orderId: order.id, panelNo });
    if (!panel) {
      throw new HttpError(404, 'PANEL_NOT_FOUND', `Panel ${panelNo} is not registered in order ${orderNo}.`, { orderNo, panelNo });
    }
    await manager.update(Image, found.id, { orderId: order.id, panelId: panel.id, uploadBatch: null });
    console.info(`[images] moved image ${id} from panel ${found.panelId} to panel ${panel.id} (${orderNo} / ${panelNo})`);
    return found;
  });
  await reconsiderBatch(image);
}

// "Seçili pano doğru": the order / panel number read from a panel label is wrong, the panel the photo was
// uploaded to is right. The selected values are recorded as the operator's correction of those fields, so the
// mismatch is not raised again; the photo itself still waits for its review.
export async function confirmLabelPanel(id) {
  await dataSource.transaction(async (manager) => {
    const image = await lockPending(manager, id, 'corrected');
    if (image.deviceType !== 'panel_label') {
      throw new HttpError(400, 'NOT_A_PANEL_LABEL', 'Only a panel label photo names a panel.');
    }
    const full = await manager.getRepository(Image).findOne({
      where: { id: image.id },
      relations: { order: true, panel: true, fields: true },
    });
    const selected = { orderNo: full.order?.orderNo ?? null, panelNo: full.panel?.panelNo ?? null };
    const reviewedAt = new Date();
    for (const field of full.fields) {
      if (!(field.key in selected) || selected[field.key] == null) continue;
      if ((field.reviewedValue ?? field.value) === selected[field.key]) continue;
      await manager.update(ImageField, field.id, {
        reviewStatus: 'corrected',
        reviewedValue: selected[field.key],
        reviewedAt,
      });
    }
  });
}

// A photo that is not of a device (the panel label) is approved on its own: its fields get the operator's
// values and it leaves the queue. Nothing else is written — no device, no change to the panel.
export async function reviewImage(id, body) {
  await dataSource.transaction(async (manager) => {
    const image = await lockPending(manager, id, 'reviewed');
    const definition = DEVICE_TYPES[image.deviceType];
    if (definition.mergeKey) {
      throw new HttpError(400, 'IS_A_DEVICE', `A ${image.deviceType} photo is approved into its device (POST /devices/commit).`);
    }
    const values = parseValues(body?.fields, definition);
    const full = await manager.getRepository(Image).findOne({ where: { id: image.id }, relations: { fields: true } });
    await recordReview(manager, full, values, null);
    await manager.update(Image, image.id, { status: IMAGE_STATUS.REVIEWED });
  });
}

// The photo, locked for the rest of the transaction; an approved one is refused with 409.
async function lockPending(manager, id, action) {
  const [row] = isUuid(id) ? await manager.query('SELECT id FROM images WITH (UPDLOCK, HOLDLOCK) WHERE id = @0', [id]) : [];
  const image = row && (await manager.getRepository(Image).findOneBy({ id: row.id }));
  if (!image) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
  if (!PENDING_STATUSES.includes(image.status)) {
    throw new HttpError(409, 'IMAGE_ALREADY_REVIEWED', `An approved image cannot be ${action}.`);
  }
  return image;
}

// The batch's ID No suggestions are worked out again without the photo. A failure leaves them as they were:
// they are only suggestions, and the photo itself is already removed or moved.
async function reconsiderBatch({ uploadBatch, deviceType }) {
  if (!uploadBatch) return;
  try {
    await inferBatchMergeKey(uploadBatch, deviceType);
  } catch (err) {
    console.error('[batch] could not infer the merge key', err);
  }
}

function parseTarget(body) {
  const orderNo = typeof body?.orderNo === 'string' ? body.orderNo.trim() : '';
  const panelNo = typeof body?.panelNo === 'string' ? body.panelNo.trim() : '';
  if (!isOrderNo(orderNo)) {
    throw new HttpError(400, 'INVALID_ORDER_NO', 'orderNo must be 7024 followed by 6 digits.', { field: 'orderNo' });
  }
  if (!panelNo) throw new HttpError(400, 'FIELD_REQUIRED', 'panelNo is required.', { field: 'panelNo' });
  return { orderNo, panelNo };
}

// { key: value } of the type's fields: trimmed, blank is no value; a key the type does not have is refused.
function parseValues(fields = {}, definition) {
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
    throw new HttpError(400, 'INVALID_FIELDS', 'fields must be an object.');
  }
  const known = new Set(definition.fields.map((f) => f.key));
  const values = {};
  for (const [key, raw] of Object.entries(fields)) {
    if (!known.has(key)) throw new HttpError(400, 'UNKNOWN_FIELD', `${key} is not a field of this type.`, { field: key });
    if (raw != null && typeof raw !== 'string') {
      throw new HttpError(400, 'INVALID_FIELD_VALUE', `${key} must be a string.`, { field: key });
    }
    const value = raw?.trim() || null;
    if (value && value.length > MAX_FIELD_LENGTH) {
      throw new HttpError(400, 'FIELD_TOO_LONG', `${key} must be at most ${MAX_FIELD_LENGTH} characters.`, { field: key });
    }
    values[key] = value;
  }
  return values;
}
