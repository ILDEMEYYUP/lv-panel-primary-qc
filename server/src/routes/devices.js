import { Router } from 'express';
import { HttpError } from '../errors.js';
import * as deviceRepository from '../repositories/deviceRepository.js';
import { commitDevice } from '../services/deviceCommit.js';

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

router.get('/devices/:id', async (req, res) => {
  const id = Number(req.params.id);
  const device = Number.isSafeInteger(id) && id > 0 ? await deviceRepository.findById(id) : null;
  if (!device) throw new HttpError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
  res.json(device);
});
