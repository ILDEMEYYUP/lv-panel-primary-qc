import { dataSource } from '../db/dataSource.js';
import { Device } from '../db/entities/Device.js';
import { Order } from '../db/entities/Order.js';
import { Panel } from '../db/entities/Panel.js';
import { DEVICE_COLUMNS } from '../devices/deviceTypes.js';

// Skorun katalog sinyali için bilinen değerler: { key: Set }. "Bilinen", veritabanında zaten kayıtlı
// demektir (PL'den seed edilmiş ya da önceden onaylanmış). Kaydı olmayan alan bu sinyali almaz.
export function findKnownValues({ deviceType, orderNo, panelNo, read }) {
  if (deviceType === 'panel_label') return panelLabelValues({ orderNo, panelNo, read });
  return deviceValues({ deviceType, orderNo, panelNo });
}

// Seçili panodaki aynı türden cihazların kolonları ve alanları.
async function deviceValues({ deviceType, orderNo, panelNo }) {
  if (!orderNo || !panelNo) return {};
  const devices = await dataSource.getRepository(Device).find({
    where: { deviceType, panel: { panelNo, order: { orderNo } } },
    relations: { fields: true },
  });
  const known = {};
  const add = (key, value) => value != null && (known[key] ??= new Set()).add(value);
  for (const device of devices) {
    for (const key of DEVICE_COLUMNS) add(key, device[key]);
    for (const field of device.fields) add(field.key, field.value);
  }
  return known;
}

// Etiketten okunan sipariş kayıtlı mı, okunan pano o siparişte var mı; LOT / pano sıra / tipik o
// panonun PL'deki değerleriyle karşılaştırılır. Okunamayan sipariş/pano no yerine seçili olan kullanılır.
async function panelLabelValues({ orderNo, panelNo, read }) {
  const known = {};
  if (read.orderNo && (await dataSource.getRepository(Order).existsBy({ orderNo: read.orderNo }))) {
    known.orderNo = new Set([read.orderNo]);
  }

  const target = { orderNo: read.orderNo ?? orderNo, panelNo: read.panelNo ?? panelNo };
  if (!target.orderNo || !target.panelNo) return known;
  const panel = await dataSource.getRepository(Panel).findOne({
    where: { panelNo: target.panelNo, order: { orderNo: target.orderNo } },
  });
  if (!panel) return known;

  if (read.panelNo) known.panelNo = new Set([panel.panelNo]);
  for (const key of ['lot', 'panoSira', 'typical']) {
    if (panel[key] != null) known[key] = new Set([panel[key]]);
  }
  return known;
}
