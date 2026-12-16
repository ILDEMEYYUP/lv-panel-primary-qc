import { Router } from 'express';
import { DEVICE_TYPES } from '../devices/deviceTypes.js';
import { HttpError, isOrderNo, parseLimit } from '../errors.js';
import * as deviceRepository from '../repositories/deviceRepository.js';
import { commitDevice } from '../services/deviceCommit.js';
import { editDevice } from '../services/deviceEdit.js';

// Cihazın iş numarası yoktur (ID No / seri no türe göre değişir ve düzeltilebilir), bu yüzden id ile adreslenir.
export const router = Router();

// Operatör onayı: görseldeki değerleri cihaz kaydına yazar. Çelişen alanlar hata değil bilgidir,
// istek yine 200 döner. "Atla" için uç yoktur: atlanan görsel kuyrukta kalır.
router.post('/devices/commit', async (req, res) => {
  const { deviceId, created, moved, filled, overwritten, conflicts } = await commitDevice(req.body);
  // Cihaz transaction kapandıktan sonra okunur (transaction içindeki kilit başka bağlantıyı bekletir).
  const device = await deviceRepository.findById(deviceId);
  res.json({ device, created, moved, filled, overwritten: overwritten.map((o) => o.key), conflicts });
});

// Device search (§4.5): GET /devices?q=&type=&orderNo=&panelNo=&limit=. q is a part of a serial number,
// ID No or designation; the others filter exactly. Every result carries its order and panel number.
router.get('/devices', async (req, res) => {
  const q = queryText(req.query, 'q', 100);
  const type = queryText(req.query, 'type', 40);
  const orderNo = queryText(req.query, 'orderNo', 50);
  const panelNo = queryText(req.query, 'panelNo', 50);
  if (type && !DEVICE_TYPES[type]?.mergeKey) {
    const allowed = Object.keys(DEVICE_TYPES).filter((key) => DEVICE_TYPES[key].mergeKey);
    throw new HttpError(400, 'INVALID_DEVICE_TYPE', `type must be one of: ${allowed.join(', ')}.`, { field: 'type' });
  }
  if (orderNo && !isOrderNo(orderNo)) {
    throw new HttpError(400, 'INVALID_ORDER_NO', 'orderNo must be 7024 followed by 6 digits.', { field: 'orderNo' });
  }
  const limit = parseLimit(req.query.limit, { fallback: 50, max: 200 });
  res.json(await deviceRepository.search({ q, type, orderNo, panelNo, limit }));
});

// A query string value: trimmed, blank means absent. A repeated parameter (?q=a&q=b) is refused.
function queryText(query, key, max) {
  const raw = query[key];
  if (raw === undefined) return null;
  if (typeof raw !== 'string') throw new HttpError(400, 'INVALID_QUERY', `${key} must be given once.`, { field: key });
  const value = raw.trim();
  if (value.length > max) throw new HttpError(400, 'FIELD_TOO_LONG', `${key} must be at most ${max} characters.`, { field: key });
  return value || null;
}

router.get('/devices/:id', async (req, res) => {
  const id = deviceIdOf(req.params);
  const device = id ? await deviceRepository.findById(id) : null;
  if (!device) throw new HttpError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
  res.json(device);
});

// "Düzenle": { fields } corrects values of an approved device by hand (services/deviceEdit.js).
// Answers the device as it is now, with the keys that changed.
router.patch('/devices/:id', async (req, res) => {
  const id = deviceIdOf(req.params);
  if (!id) throw new HttpError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
  const { changed } = await editDevice(id, req.body);
  res.json({ device: await deviceRepository.findById(id), changed });
});

function deviceIdOf(params) {
  const id = Number(params.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
