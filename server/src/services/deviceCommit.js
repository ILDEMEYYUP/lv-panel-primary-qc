import { In } from 'typeorm';
import { dataSource } from '../db/dataSource.js';
import { Device } from '../db/entities/Device.js';
import { DeviceField } from '../db/entities/DeviceField.js';
import { IMAGE_STATUS, Image } from '../db/entities/Image.js';
import { ImageField } from '../db/entities/ImageField.js';
import { Panel } from '../db/entities/Panel.js';
import { DEVICE_COLUMNS, DEVICE_TYPES, isDeviceType } from '../devices/deviceTypes.js';
import { HttpError, isUuid } from '../errors.js';

// Kolon uzunlukları (entity'lerle aynı); daha uzun değer SQL'de 500 yerine burada 400 olur.
const MAX_LENGTH = { tag: 50, designation: 50, yellowLabel: 200 };
const MAX_FIELD_LENGTH = 500;
const MAX_REVIEWER_LENGTH = 100;
// Photos approved together as one device (the sides of one breaker uploaded at once).
const MAX_GROUP_SIZE = 20;

// Operatörün onayladığı değerleri cihaz kaydına yazar (proje dokümanı §3.2, §4.3).
// Tamamı tek transaction: cihaz bul/oluştur → değerleri birleştir → görselin alanlarını ve
// durumunu güncelle. Çelişkiler sessizce çözülmez:
//  - cihaz başka panodaysa 409 döner; operatör "taşı" derse aynı istek confirmMove ile tekrar gelir,
//  - kayıtlı değerle çelişen alan yazılmaz, conflicts'te döner (istek yine başarılıdır). Operatör
//    "yeniyi yaz" derse aynı istek resolveConflicts: { key: 'incoming' } ile tekrar gelir; onaylanmış
//    görsel yalnızca bu yolla ve yalnızca bağlı olduğu cihaz için yeniden gönderilebilir.
// deviceId verilirse cihaz mergeKey ile aranmaz, o cihaz kullanılır: ID No'su görünmeyen bir kare (ör. yalnızca
// sarı etiketli ön yüz) operatörün seçtiği, aynı panodaki mevcut cihaza eklenir. Karede ID No da varsa aynı olmalıdır.
// Group approval: imageIds (instead of imageId) are photos of one device approved together — e.g. the front,
// back and side of a breaker uploaded at once. They must be of the same type and panel; one device is written,
// every photo gets the review and is taken off the queue. sources names the photo each value came from
// (device_fields.sourceImageId); a value without one is credited to the first photo.
export async function commitDevice(body) {
  const { imageIds, sources, deviceType, values, mergeKey, deviceId, confirmMove, reviewedBy, overwrite } =
    parseRequest(body);

  return dataSource.transaction(async (manager) => {
    const images = await loadImages(manager, imageIds);
    const reviewed = images.filter((image) => image.status === IMAGE_STATUS.REVIEWED).length;
    // Approved photos are sent again only to write a conflicting value ("Yeniyi yaz"), all of them together.
    const resolving = reviewed === images.length;
    if ((resolving && overwrite.size === 0) || (reviewed > 0 && !resolving)) {
      throw new HttpError(
        409,
        'IMAGE_ALREADY_REVIEWED',
        images.length === 1 ? 'This image has already been reviewed.' : 'An image of this group has already been reviewed.',
      );
    }
    for (const image of images) {
      if (image.deviceType !== deviceType) {
        throw new HttpError(400, 'DEVICE_TYPE_MISMATCH', `The image was uploaded as ${image.deviceType}, not ${deviceType}.`);
      }
      if (!image.panelId) {
        throw new HttpError(400, 'IMAGE_HAS_NO_PANEL', 'A device can only be recorded for an image uploaded to a panel.');
      }
    }
    const { panelId } = images[0];
    if (images.some((image) => image.panelId !== panelId)) {
      throw new HttpError(400, 'IMAGES_IN_DIFFERENT_PANELS', 'Images approved together must belong to the same panel.');
    }

    const found = deviceId
      ? await findChosenDevice(manager, { deviceId, deviceType, mergeKey, panelId })
      : await findOrCreateDevice(manager, { deviceType, mergeKey, panelId, confirmMove, reviewedBy });
    const { device, created, moved } = found;
    // A panel marked as having no primary devices has one now: the mark no longer holds.
    await manager.query('UPDATE panels SET isEmpty = 0 WHERE id = @0 AND isEmpty = 1', [device.panelId]);
    // A photo added to a chosen device carries that device's ID No from now on (recorded as corrected).
    if (deviceId) values[DEVICE_TYPES[deviceType].mergeKey] = device.mergeKey;
    // Onaylanmış görsel başka bir cihaza yazılamaz (açılan/taşınan kayıt transaction ile geri alınır).
    if (resolving && images.some((image) => device.id !== image.deviceId)) {
      throw new HttpError(409, 'IMAGE_ALREADY_REVIEWED', 'This image has already been reviewed for another device.');
    }
    const sourceOf = (key) => sources.get(key) ?? imageIds[0];
    const { filled, overwritten, conflicts } = await mergeValues(manager, device, values, sourceOf, overwrite);
    if (overwritten.length > 0) {
      console.info(
        `[devices] overwrote ${overwritten.map((o) => `${o.key} ${o.previous} → ${o.value}`).join(', ')} on device ${device.id} (${device.mergeKey})${reviewedBy ? `, by ${reviewedBy}` : ''}`,
      );
    }
    for (const image of images) await recordReview(manager, image, values, reviewedBy);
    await manager.update(Image, { id: In(imageIds) }, { deviceId: device.id, status: IMAGE_STATUS.REVIEWED });

    return { deviceId: device.id, created, moved, filled, overwritten, conflicts };
  });
}

// The images in the order they were sent (the first one is credited with values that name no source).
async function loadImages(manager, imageIds) {
  const images = await manager.getRepository(Image).find({ where: { id: In(imageIds) }, relations: { fields: true } });
  const byId = new Map(images.map((image) => [image.id.toLowerCase(), image]));
  return imageIds.map((id) => {
    const image = byId.get(id);
    if (!image) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.', imageIds.length > 1 ? { imageId: id } : undefined);
    return image;
  });
}

// Operatörün seçtiği cihaz: aynı tür ve görselin panosunda olmalı (liste o panonun cihazlarıdır).
// Satır kilitlenir; aynı cihaza eşzamanlı onaylar sıraya girer.
async function findChosenDevice(manager, { deviceId, deviceType, mergeKey, panelId }) {
  const [row] = await manager.query('SELECT id FROM devices WITH (UPDLOCK, HOLDLOCK) WHERE id = @0', [deviceId]);
  const device = row && (await manager.getRepository(Device).findOne({ where: { id: row.id }, relations: { fields: true } }));
  if (!device) throw new HttpError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
  if (device.deviceType !== deviceType) {
    throw new HttpError(400, 'DEVICE_TYPE_MISMATCH', `Device ${deviceId} is a ${device.deviceType}, not a ${deviceType}.`);
  }
  if (device.panelId !== panelId) {
    throw new HttpError(400, 'DEVICE_NOT_IN_PANEL', 'The chosen device is not in the panel of this image.');
  }
  if (mergeKey && mergeKey !== device.mergeKey) {
    const keyField = DEVICE_TYPES[deviceType].mergeKey;
    throw new HttpError(
      400,
      'MERGE_KEY_MISMATCH',
      `This image shows ${keyField} ${mergeKey}, the chosen device is ${device.mergeKey}.`,
      { field: keyField, deviceMergeKey: device.mergeKey },
    );
  }
  return { device, created: false, moved: false };
}

// (deviceType, mergeKey) satırı UPDLOCK + HOLDLOCK ile okunur: aynı cihaz için eşzamanlı iki onay
// sıraya girer, ikisi birden "yok" görüp iki kayıt açmaya çalışmaz.
async function findOrCreateDevice(manager, { deviceType, mergeKey, panelId, confirmMove, reviewedBy }) {
  const [row] = await manager.query(
    'SELECT id FROM devices WITH (UPDLOCK, HOLDLOCK) WHERE deviceType = @0 AND mergeKey = @1',
    [deviceType, mergeKey],
  );
  const devices = manager.getRepository(Device);

  if (!row) {
    const device = await devices.save({ panelId, deviceType, mergeKey });
    return { device: { ...device, fields: [] }, created: true, moved: false };
  }

  const device = await devices.findOne({ where: { id: row.id }, relations: { fields: true } });
  if (device.panelId === panelId) return { device, created: false, moved: false };

  if (!confirmMove) {
    const panel = await manager.getRepository(Panel).findOne({ where: { id: device.panelId }, relations: { order: true } });
    throw new HttpError(
      409,
      'DEVICE_EXISTS_IN_ANOTHER_PANEL',
      `${mergeKey} is already registered in panel ${panel.panelNo} of order ${panel.order.orderNo}.`,
      { existingDevice: { id: device.id, panelId: panel.id, panelNo: panel.panelNo, orderNo: panel.order.orderNo } },
    );
  }

  // Taşıma operatörün açık kararıdır; denetim tablosu olmadığından en azından loglanır.
  console.info(
    `[devices] moved device ${device.id} (${deviceType} ${mergeKey}) from panel ${device.panelId} to panel ${panelId}${reviewedBy ? `, by ${reviewedBy}` : ''}`,
  );
  await devices.update(device.id, { panelId });
  return { device: { ...device, panelId }, created: false, moved: true };
}

// Her değer için: kayıtta yoksa yazılır (filled), aynıysa dokunulmaz, farklıysa yazılmaz (conflicts) —
// operatör o alan için "yeniyi yaz" dediyse (overwrite) yazılır (overwritten). Boş gelen değer hiçbir şeyi silmez.
async function mergeValues(manager, device, values, sourceOf, overwrite) {
  const filled = [];
  const overwritten = [];
  const conflicts = [];
  const shouldWrite = (key, existing, incoming) => {
    if (incoming == null) return false;
    if (existing == null) {
      filled.push(key);
      return true;
    }
    if (existing === incoming) return false;
    if (overwrite.has(key)) {
      overwritten.push({ key, previous: existing, value: incoming });
      return true;
    }
    conflicts.push({ key, existing, incoming });
    return false;
  };

  const columnUpdates = {};
  for (const key of DEVICE_COLUMNS) {
    if (shouldWrite(key, device[key], values[key])) columnUpdates[key] = values[key];
  }
  if (Object.keys(columnUpdates).length > 0) await manager.update(Device, device.id, columnUpdates);

  const fieldRepo = manager.getRepository(DeviceField);
  const stored = new Map(device.fields.map((f) => [f.key, f]));
  for (const [key, incoming] of Object.entries(values)) {
    if (DEVICE_COLUMNS.includes(key)) continue;
    const row = stored.get(key);
    if (shouldWrite(key, row?.value ?? null, incoming)) {
      await fieldRepo.save({ ...row, deviceId: device.id, key, value: incoming, sourceImageId: sourceOf(key) });
    }
  }
  return { filled, overwritten, conflicts };
}

// Görselden okunan her alan için operatörün kararı: okunanı aynen onayladıysa approved,
// değiştirdiyse corrected. Eski yüklemelerde olmayan alan satırları burada açılır.
// Also used for a photo that is not of a device (services/imageActions.js: reviewImage).
export async function recordReview(manager, image, values, reviewedBy) {
  const repo = manager.getRepository(ImageField);
  const stored = new Map(image.fields.map((f) => [f.key, f]));
  const reviewedAt = new Date();
  for (const { key } of DEVICE_TYPES[image.deviceType].fields) {
    const row = stored.get(key);
    const incoming = values[key] ?? null;
    await repo.save({
      ...row,
      imageId: image.id,
      key,
      reviewStatus: incoming === (row?.value ?? null) ? 'approved' : 'corrected',
      reviewedValue: incoming,
      reviewedBy,
      reviewedAt,
    });
  }
}

function parseRequest(body) {
  const {
    imageId,
    imageIds: rawImageIds,
    sources: rawSources = {},
    deviceType,
    fields = {},
    deviceId = null,
    confirmMove = false,
    reviewedBy,
    resolveConflicts = {},
  } = body ?? {};

  const imageIds = parseImageIds(rawImageIds, imageId);
  if (!isDeviceType(deviceType)) throw new HttpError(400, 'INVALID_DEVICE_TYPE', 'Unknown device type.');
  const definition = DEVICE_TYPES[deviceType];
  if (!definition.mergeKey) {
    throw new HttpError(400, 'NOT_A_DEVICE', `${deviceType} is not a device and cannot be committed.`);
  }

  // Kimlik doğrulama bu sürümde yok; serbest metin isim izlenebilirlik sağlamadığı için arayüz göndermez.
  // Gelirse saklanır (ileride oturumdaki kullanıcı buraya yazılacak), gelmezse null.
  if (reviewedBy != null && typeof reviewedBy !== 'string') {
    throw new HttpError(400, 'INVALID_REVIEWER', 'reviewedBy must be a string.');
  }
  const reviewer = reviewedBy?.trim() || null;
  if (reviewer && reviewer.length > MAX_REVIEWER_LENGTH) {
    throw new HttpError(400, 'INVALID_REVIEWER', `reviewedBy must be at most ${MAX_REVIEWER_LENGTH} characters.`);
  }
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
    throw new HttpError(400, 'INVALID_FIELDS', 'fields must be an object.');
  }

  // Değerler kırpılır, boş metin "değer yok" sayılır. Tanımda olmayan alan kabul edilmez.
  const known = new Map(definition.fields.map((f) => [f.key, f]));
  const values = {};
  for (const [key, raw] of Object.entries(fields)) {
    if (!known.has(key)) throw new HttpError(400, 'UNKNOWN_FIELD', `${key} is not a field of ${deviceType}.`, { field: key });
    if (raw != null && typeof raw !== 'string') {
      throw new HttpError(400, 'INVALID_FIELD_VALUE', `${key} must be a string.`, { field: key });
    }
    const value = raw?.trim() || null;
    const max = MAX_LENGTH[key] ?? MAX_FIELD_LENGTH;
    if (value && value.length > max) {
      throw new HttpError(400, 'FIELD_TOO_LONG', `${key} must be at most ${max} characters.`, { field: key });
    }
    values[key] = value;
  }

  if (deviceId !== null && !(Number.isSafeInteger(deviceId) && deviceId > 0)) {
    throw new HttpError(400, 'INVALID_DEVICE_ID', 'deviceId must be a positive integer.');
  }

  const keyField = known.get(definition.mergeKey);
  let mergeKey = values[keyField.key];
  if (mergeKey && keyField.uppercase) mergeKey = mergeKey.toUpperCase();
  const validKey = !keyField.pattern || new RegExp(keyField.pattern).test(mergeKey ?? '');
  // The operator chose the device: an ID No that is not a valid one (a partial read such as "OE/260921")
  // says nothing about which device this is; the chosen device's ID No is recorded instead.
  if (deviceId && mergeKey && !validKey) mergeKey = null;
  if (mergeKey) {
    if (!validKey) {
      throw new HttpError(400, 'INVALID_MERGE_KEY', `${keyField.key} has an invalid format: expected ${keyField.format}.`, {
        field: keyField.key,
      });
    }
    values[keyField.key] = mergeKey;
  } else if (!deviceId) {
    // Mevcut cihaza eklenen karede ID No olmayabilir; o zaman cihaz deviceId ile bellidir.
    throw new HttpError(400, 'MERGE_KEY_REQUIRED', `${keyField.key} is required to record a ${deviceType}.`, {
      field: keyField.key,
    });
  }

  // Çelişki kararı alan başına: 'existing' (varsayılan) kayıtlıyı tutar, 'incoming' gelen değeri yazar.
  if (typeof resolveConflicts !== 'object' || resolveConflicts === null || Array.isArray(resolveConflicts)) {
    throw new HttpError(400, 'INVALID_RESOLUTION', 'resolveConflicts must be an object.');
  }
  const overwrite = new Set();
  for (const [key, choice] of Object.entries(resolveConflicts)) {
    if (!known.has(key)) throw new HttpError(400, 'UNKNOWN_FIELD', `${key} is not a field of ${deviceType}.`, { field: key });
    if (choice !== 'incoming' && choice !== 'existing') {
      throw new HttpError(400, 'INVALID_RESOLUTION', `${key} must be resolved as 'incoming' or 'existing'.`, { field: key });
    }
    if (choice === 'incoming') overwrite.add(key);
  }

  return {
    imageIds,
    sources: parseSources(rawSources, known, imageIds),
    deviceType,
    values,
    mergeKey,
    deviceId,
    confirmMove: confirmMove === true,
    reviewedBy: reviewer,
    overwrite,
  };
}

// imageIds for a group approval, else the single imageId; lowercased, distinct.
function parseImageIds(imageIds, imageId) {
  if (imageIds === undefined) {
    if (!isUuid(imageId)) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
    return [imageId.toLowerCase()];
  }
  if (!Array.isArray(imageIds) || imageIds.length === 0 || imageIds.length > MAX_GROUP_SIZE) {
    throw new HttpError(400, 'INVALID_IMAGE_IDS', `imageIds must list 1 to ${MAX_GROUP_SIZE} images.`);
  }
  if (!imageIds.every(isUuid)) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
  const ids = imageIds.map((id) => id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'INVALID_IMAGE_IDS', 'imageIds must not repeat an image.');
  return ids;
}

// sources: { fieldKey: imageId } — which photo of the request each value was taken from.
function parseSources(sources, known, imageIds) {
  if (typeof sources !== 'object' || sources === null || Array.isArray(sources)) {
    throw new HttpError(400, 'INVALID_SOURCE', 'sources must be an object.');
  }
  const parsed = new Map();
  for (const [key, id] of Object.entries(sources)) {
    if (!known.has(key)) throw new HttpError(400, 'UNKNOWN_FIELD', `${key} is not a field of this device type.`, { field: key });
    const imageId = typeof id === 'string' ? id.toLowerCase() : null;
    if (!imageIds.includes(imageId)) {
      throw new HttpError(400, 'INVALID_SOURCE', `The source of ${key} must be one of the images.`, { field: key });
    }
    parsed.set(key, imageId);
  }
  return parsed;
}
