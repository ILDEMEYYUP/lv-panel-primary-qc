import { In } from 'typeorm';
import { dataSource } from '../db/dataSource.js';
import { Device } from '../db/entities/Device.js';
import { escapeLike } from '../db/sql.js';
import { DEVICE_COLUMNS, DEVICE_TYPES } from '../devices/deviceTypes.js';

// Panonun cihazları rapordaki sırayla (eklenme sırası); alanlar aynı sorgudaki join ile gelir.
export async function listByPanel(panelId) {
  const devices = await dataSource.getRepository(Device).find({
    where: { panelId },
    relations: { fields: true, edits: true },
    order: { id: 'ASC', fields: { id: 'ASC' } },
  });
  return toRecords(devices);
}

// Every device of an order in one query, in report order within each panel (order of addition).
export async function listByOrder(orderNo) {
  const devices = await dataSource.getRepository(Device).find({
    where: { panel: { order: { orderNo } } },
    relations: { fields: true, edits: true },
    order: { id: 'ASC', fields: { id: 'ASC' } },
  });
  return toRecords(devices);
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
    relations: { fields: true, edits: true, panel: { order: true } },
  });
  const readings = await sourceReadings(devices);
  const byId = new Map(devices.map((d) => [d.id, d]));
  const items = ids.map((id) => {
    const device = byId.get(id);
    return { ...toRecord(device, readings), panelNo: device.panel.panelNo, orderNo: device.panel.order.orderNo };
  });
  return { items, hasMore: rows.length > limit };
}

export async function findById(id) {
  const device = await dataSource.getRepository(Device).findOne({
    where: { id },
    relations: { fields: true, edits: true, panel: { order: true } },
  });
  if (!device) return null;
  return {
    ...toRecord(device, await sourceReadings([device])),
    panelNo: device.panel.panelNo,
    orderNo: device.panel.order.orderNo,
  };
}

export const MANUAL_NOTE = 'Elle düzeltildi';

async function toRecords(devices) {
  const readings = await sourceReadings(devices);
  return devices.map((device) => toRecord(device, readings));
}

// What the photos approved into each device read, by "deviceId|key": [{ value, score, note }]. A value is
// shown with the best reading of it among all of the device's photos, not only the photo it was credited to
// (a group approval credits a value nobody chose a source for to its first photo).
async function sourceReadings(devices) {
  const ids = devices.map((d) => d.id);
  const readings = new Map();
  // SQL Server takes at most 2100 parameters in one query.
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const rows = await dataSource.query(
      `SELECT i.deviceId, f.[key], f.value, f.score, f.note
       FROM image_fields f JOIN images i ON i.id = f.imageId
       WHERE f.value IS NOT NULL AND i.deviceId IN (${chunk.map((_, n) => `@${n}`).join(', ')})`,
      chunk,
    );
    for (const row of rows) {
      const key = `${row.deviceId}|${row.key}`;
      readings.set(key, [...(readings.get(key) ?? []), row]);
    }
  }
  return readings;
}

// tag / designation / yellowLabel cihazın kolonlarıdır; fields yalnızca device_fields satırlarıdır,
// cihaz türü tanımındaki sırayla (tanımda olmayan anahtarlar sona eklenir).
// A field carries the score and note of the best reading of its value among the device's photos. A value no
// photo read (typed at approval, or changed later with "Düzenle") has no score and the note "Elle düzeltildi"; editedAt
// is the time of the edit that wrote it. edits: { key: editedAt } for every value (columns and the merge key
// too) that is still the one its latest edit wrote.
function toRecord(device, readings) {
  const definition = DEVICE_TYPES[device.deviceType];
  const order = (definition?.fields ?? []).map((f) => f.key);
  const rank = (key) => (order.includes(key) ? order.indexOf(key) : order.length);
  const latestEdit = new Map(
    [...(device.edits ?? [])].sort((a, b) => a.id - b.id).map((edit) => [edit.key, edit]),
  );
  const editedAt = (key, value) => {
    const edit = latestEdit.get(key);
    return edit && edit.value === (value ?? null) ? edit.editedAt.toISOString() : null;
  };
  const fields = [...device.fields]
    .sort((a, b) => rank(a.key) - rank(b.key))
    .map((f) => {
      const edited = editedAt(f.key, f.value);
      const read = readings.get(`${device.id}|${f.key}`) ?? [];
      const best = edited
        ? null
        : read.filter((r) => r.value === f.value).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
      return {
        key: f.key,
        value: f.value,
        sourceImageId: f.sourceImageId?.toLowerCase() ?? null,
        score: best ? best.score : null,
        note: best ? best.note : edited || read.length > 0 ? MANUAL_NOTE : null,
        editedAt: edited,
      };
    });
  const valueOf = (key) =>
    DEVICE_COLUMNS.includes(key)
      ? device[key]
      : key === definition?.mergeKey
        ? device.mergeKey
        : device.fields.find((f) => f.key === key)?.value;
  const edits = Object.fromEntries(
    [...latestEdit.keys()].map((key) => [key, editedAt(key, valueOf(key))]).filter(([, at]) => at),
  );

  return {
    id: device.id,
    panelId: device.panelId,
    deviceType: device.deviceType,
    mergeKey: device.mergeKey,
    tag: device.tag,
    designation: device.designation,
    yellowLabel: device.yellowLabel,
    fields,
    edits,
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
