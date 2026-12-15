import { In } from 'typeorm';
import { dataSource } from '../db/dataSource.js';
import { Device } from '../db/entities/Device.js';
import { escapeLike } from '../db/sql.js';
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

// Device search (§4.5): q is matched anywhere in the serial number / ID No (the merge key) and the designation
// (BC01, MCB01); type, orderNo and panelNo narrow it down exactly. Newest orders first, then PL order.
// One query finds the ids (limit + 1, to tell whether there are more), a second reads those devices with
// their fields, panel and order. Returns { items, hasMore }.
export async function search({ q, type, orderNo, panelNo, limit }) {
  const params = [];
  const param = (value) => `@${params.push(value) - 1}`;
  const where = [];
  if (q) {
    const term = param(`%${escapeLike(q)}%`);
    where.push(`(d.mergeKey LIKE ${term} ESCAPE '\\' OR d.designation LIKE ${term} ESCAPE '\\')`);
  }
  if (type) where.push(`d.deviceType = ${param(type)}`);
  if (orderNo) where.push(`o.orderNo = ${param(orderNo)}`);
  if (panelNo) where.push(`p.panelNo = ${param(panelNo)}`);

  const rows = await dataSource.query(
    `SELECT TOP (${param(limit + 1)}) d.id
     FROM devices d JOIN panels p ON p.id = d.panelId JOIN orders o ON o.id = p.orderId
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY o.createdAt DESC, o.orderNo, CASE WHEN p.position IS NULL THEN 1 ELSE 0 END, p.position, p.id, d.id`,
    params,
  );
  const ids = rows.slice(0, limit).map((r) => r.id);
  if (ids.length === 0) return { items: [], hasMore: false };

  const devices = await dataSource.getRepository(Device).find({
    where: { id: In(ids) },
    relations: { fields: true, panel: { order: true } },
  });
  const byId = new Map(devices.map((d) => [d.id, d]));
  const items = ids.map((id) => {
    const device = byId.get(id);
    return { ...toRecord(device), panelNo: device.panel.panelNo, orderNo: device.panel.order.orderNo };
  });
  return { items, hasMore: rows.length > limit };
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
