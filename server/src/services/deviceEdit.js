import { dataSource } from '../db/dataSource.js';
import { Device } from '../db/entities/Device.js';
import { DeviceEdit } from '../db/entities/DeviceEdit.js';
import { DeviceField } from '../db/entities/DeviceField.js';
import { Panel } from '../db/entities/Panel.js';
import { DEVICE_COLUMNS, DEVICE_TYPES } from '../devices/deviceTypes.js';
import { HttpError } from '../errors.js';

// Column lengths (entities); a longer value is refused here instead of failing in SQL.
const MAX_LENGTH = { tag: 50, designation: 50, yellowLabel: 200 };
const MAX_FIELD_LENGTH = 500;

// "Düzenle": the operator corrects values of an approved device by hand. fields: { key: value } of the type's
// fields; only the ones that differ from the record are written, blank clears a value (the merge key cannot be
// cleared). Every change is kept in device_edits with the value it replaced and the time. An edited value is no
// longer the photo's reading, so it names no source photo.
// A new ID No that another device of the type already has is refused with 409, the same answer as an approval
// that finds the ID No in another panel (DEVICE_EXISTS_IN_ANOTHER_PANEL) or, within the panel, DEVICE_EXISTS.
// Returns { deviceId, changed: [keys] }.
export async function editDevice(id, body) {
  return dataSource.transaction(async (manager) => {
    const [row] = await manager.query('SELECT id FROM devices WITH (UPDLOCK, HOLDLOCK) WHERE id = @0', [id]);
    const device = row && (await manager.getRepository(Device).findOne({ where: { id: row.id }, relations: { fields: true } }));
    if (!device) throw new HttpError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
    const definition = DEVICE_TYPES[device.deviceType];
    const values = parseValues(body?.fields, definition);

    const stored = new Map(device.fields.map((f) => [f.key, f]));
    const current = (key) => {
      if (DEVICE_COLUMNS.includes(key)) return device[key] ?? null;
      if (key === definition.mergeKey) return device.mergeKey;
      return stored.get(key)?.value ?? null;
    };
    const changes = Object.entries(values).filter(([key, value]) => value !== current(key));
    if (changes.length === 0) return { deviceId: device.id, changed: [] };

    const editedAt = new Date();
    const deviceUpdates = {};
    for (const [key, value] of changes) {
      if (key === definition.mergeKey) {
        await assertMergeKeyFree(manager, device, value);
        deviceUpdates.mergeKey = value;
      }
      if (DEVICE_COLUMNS.includes(key)) {
        deviceUpdates[key] = value;
      } else {
        // The merge key is also kept as a field row, like an approval writes it.
        await manager.getRepository(DeviceField).save({ ...stored.get(key), deviceId: device.id, key, value, sourceImageId: null });
      }
      await manager.insert(DeviceEdit, { deviceId: device.id, key, previousValue: current(key), value, editedAt });
    }
    // The record's updatedAt moves with any change, also one that is only in its field rows.
    await manager.update(Device, device.id, { ...deviceUpdates, updatedAt: editedAt });
    console.info(
      `[devices] edited ${changes.map(([key, value]) => `${key} ${current(key)} → ${value}`).join(', ')} on device ${device.id}`,
    );
    return { deviceId: device.id, changed: changes.map(([key]) => key) };
  });
}

async function assertMergeKeyFree(manager, device, mergeKey) {
  const [other] = await manager.query(
    'SELECT id, panelId FROM devices WITH (UPDLOCK, HOLDLOCK) WHERE deviceType = @0 AND mergeKey = @1 AND id <> @2',
    [device.deviceType, mergeKey, device.id],
  );
  if (!other) return;
  const panel = await manager.getRepository(Panel).findOne({ where: { id: other.panelId }, relations: { order: true } });
  const existingDevice = { id: other.id, panelId: panel.id, panelNo: panel.panelNo, orderNo: panel.order.orderNo };
  const keyField = DEVICE_TYPES[device.deviceType].mergeKey;
  if (other.panelId !== device.panelId) {
    throw new HttpError(
      409,
      'DEVICE_EXISTS_IN_ANOTHER_PANEL',
      `${mergeKey} is already registered in panel ${panel.panelNo} of order ${panel.order.orderNo}.`,
      { field: keyField, existingDevice },
    );
  }
  throw new HttpError(409, 'DEVICE_EXISTS', `${mergeKey} is already another device of this panel.`, {
    field: keyField,
    existingDevice,
  });
}

// Trimmed values of the type's fields; blank is no value. The merge key is required and must match its format
// (an ID No is upper-cased, as on approval).
function parseValues(fields, definition) {
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
    throw new HttpError(400, 'INVALID_FIELDS', 'fields must be an object.');
  }
  const known = new Map(definition.fields.map((f) => [f.key, f]));
  const values = {};
  for (const [key, raw] of Object.entries(fields)) {
    const field = known.get(key);
    if (!field) throw new HttpError(400, 'UNKNOWN_FIELD', `${key} is not a field of this device type.`, { field: key });
    if (raw != null && typeof raw !== 'string') {
      throw new HttpError(400, 'INVALID_FIELD_VALUE', `${key} must be a string.`, { field: key });
    }
    let value = raw?.trim() || null;
    const max = MAX_LENGTH[key] ?? MAX_FIELD_LENGTH;
    if (value && value.length > max) {
      throw new HttpError(400, 'FIELD_TOO_LONG', `${key} must be at most ${max} characters.`, { field: key });
    }
    if (key === definition.mergeKey) {
      if (!value) throw new HttpError(400, 'MERGE_KEY_REQUIRED', `${key} cannot be cleared.`, { field: key });
      if (field.uppercase) value = value.toUpperCase();
      if (field.pattern && !new RegExp(field.pattern).test(value)) {
        throw new HttpError(400, 'INVALID_MERGE_KEY', `${key} has an invalid format: expected ${field.format}.`, { field: key });
      }
    }
    values[key] = value;
  }
  return values;
}
