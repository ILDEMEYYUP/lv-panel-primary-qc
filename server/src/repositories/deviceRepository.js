import { dataSource } from '../db/dataSource.js';
import { Device } from '../db/entities/Device.js';
import { DEVICE_COLUMNS, DEVICE_TYPES } from '../devices/deviceTypes.js';

// Panonun cihazları rapordaki sırayla (eklenme sırası); alanlar aynı sorgudaki join ile gelir.
export async function listByPanel(panelId) {
  const devices = await dataSource.getRepository(Device).find({
    where: { panelId },
    relations: { fields: true },
    order: { id: 'ASC', fields: { id: 'ASC' } },
  });
  return devices.map(toRecord);
}

// Every device of an order in one query, in report order within each panel (order of addition).
export async function listByOrder(orderNo) {
  const devices = await dataSource.getRepository(Device).find({
    where: { panel: { order: { orderNo } } },
    relations: { fields: true },
    order: { id: 'ASC', fields: { id: 'ASC' } },
  });
  return devices.map(toRecord);
}

export async function findById(id) {
  const device = await dataSource.getRepository(Device).findOne({
    where: { id },
    relations: { fields: true, panel: { order: true } },
  });
  if (!device) return null;
  return {
    ...toRecord(device),
    panelNo: device.panel.panelNo,
    orderNo: device.panel.order.orderNo,
  };
}

// tag / designation / yellowLabel cihazın kolonlarıdır; fields yalnızca device_fields satırlarıdır,
// cihaz türü tanımındaki sırayla (tanımda olmayan anahtarlar sona eklenir).
function toRecord(device) {
  const order = (DEVICE_TYPES[device.deviceType]?.fields ?? []).map((f) => f.key);
  const rank = (key) => (order.includes(key) ? order.indexOf(key) : order.length);
  const fields = [...device.fields]
    .sort((a, b) => rank(a.key) - rank(b.key))
    .map((f) => ({
      key: f.key,
      value: f.value,
      sourceImageId: f.sourceImageId?.toLowerCase() ?? null,
    }));

  return {
    id: device.id,
    panelId: device.panelId,
    deviceType: device.deviceType,
    mergeKey: device.mergeKey,
    tag: device.tag,
    designation: device.designation,
    yellowLabel: device.yellowLabel,
    fields,
    ...completeness(device, fields),
    createdAt: device.createdAt.toISOString(),
    updatedAt: device.updatedAt.toISOString(),
  };
}

// SQL'de aynı kural: d takma adlı cihaz satırı eksikse doğru olan koşul (pano sayımlarında kullanılır).
// Anahtarlar koddaki sabit tanımlardan gelir, kullanıcı girdisi değildir.
export const INCOMPLETE_DEVICE_SQL = (() => {
  const byType = Object.entries(DEVICE_TYPES)
    .map(([type, definition]) => {
      const checks = definition.fields
        .filter((f) => f.reportRequired && f.key !== definition.mergeKey)
        .map(({ key }) => {
          if (!/^\w+$/.test(key)) throw new Error(`Unexpected field key ${key}`);
          return DEVICE_COLUMNS.includes(key)
            ? `ISNULL(d.${key}, '') = ''`
            : `NOT EXISTS (SELECT 1 FROM device_fields f WHERE f.deviceId = d.id AND f.[key] = '${key}' AND ISNULL(f.value, '') <> '')`;
        });
      return checks.length ? `(d.deviceType = '${type}' AND (${checks.join(' OR ')}))` : null;
    })
    .filter(Boolean);
  return byType.length ? byType.join(' OR ') : '1 = 0';
})();

// PL raporunda dolu olması beklenen alanlardan boş olanlar (deviceTypes.js: reportRequired).
// complete: hiç boş yoksa true; türün tanımında işaretli alan yoksa null (eksikliği bilinmez).
function completeness(device, fields) {
  const definition = DEVICE_TYPES[device.deviceType];
  const required = (definition?.fields ?? []).filter((f) => f.reportRequired).map((f) => f.key);
  if (required.length === 0) return { missingFields: [], complete: null };
  const valueOf = (key) => {
    if (DEVICE_COLUMNS.includes(key)) return device[key];
    if (key === definition.mergeKey) return device.mergeKey;
    return fields.find((f) => f.key === key)?.value;
  };
  const missingFields = required.filter((key) => !valueOf(key));
  return { missingFields, complete: missingFields.length === 0 };
}
