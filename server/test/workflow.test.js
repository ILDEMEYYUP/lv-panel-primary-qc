import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { makeImage } from './fixtures.js';

// The operator's actions around the approval: the panel label photo, removing and moving a photo, marking a
// panel empty and correcting an approved device. A database of its own, so it runs beside the other files.
const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lv-qc-workflow-'));
process.env.UPLOAD_DIR = uploadDir;
// Reading is not the subject here: with no key the model is not called and photos stay "uploaded".
process.env.GEMINI_API_KEY = '';
process.env.DB_NAME = 'lv_panel_qc_workflow_test';
const { createApp } = await import('../src/app.js');
const { dataSource } = await import('../src/db/dataSource.js');
const { dropDatabase, ensureDatabase } = await import('../src/db/admin.js');

const ORDER = '7024000001';
let server;
let baseUrl;
const originalInfo = console.info;

before(async () => {
  console.info = () => {};
  await dropDatabase(process.env.DB_NAME);
  await ensureDatabase(process.env.DB_NAME);
  await dataSource.initialize();
  await dataSource.runMigrations();
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://localhost:${server.address().port}/api`;

  assert.equal((await send('POST', '/orders', { orderNo: ORDER, customer: 'TEST', cubicleType: 'S8 SIVACON' })).status, 201);
  for (const panelNo of ['1', '2', '3', '10']) {
    assert.equal((await send('POST', `/orders/${ORDER}/panels`, { panelNo })).status, 201);
  }
});

after(async () => {
  console.info = originalInfo;
  server?.close();
  if (dataSource.isInitialized) await dataSource.destroy();
  await dropDatabase(process.env.DB_NAME);
  await fs.rm(uploadDir, { recursive: true, force: true });
});

async function send(method, url, body) {
  const res = await fetch(`${baseUrl}${url}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

async function upload({ panelNo, deviceType = 'circuit_breaker', uploadBatch }) {
  const form = new FormData();
  form.append('image', new Blob([await makeImage.goodJpeg()], { type: 'image/jpeg' }), 'foto.jpg');
  form.append('deviceType', deviceType);
  form.append('orderNo', ORDER);
  form.append('panelNo', panelNo);
  if (uploadBatch) form.append('uploadBatch', uploadBatch);
  const res = await fetch(`${baseUrl}/images`, { method: 'POST', body: form });
  assert.equal(res.status, 201);
  return res.json();
}

// What the reading would have written: the tests set the fields directly.
async function setRead(imageId, values) {
  for (const [key, value] of Object.entries(values)) {
    await dataSource.query('UPDATE image_fields SET value = @2, score = 90, note = @3 WHERE imageId = @0 AND [key] = @1', [
      imageId,
      key,
      value,
      'Okuma notu',
    ]);
  }
  await dataSource.query("UPDATE images SET status = 'extracted' WHERE id = @0", [imageId]);
}

const pendingCount = async () => (await send('GET', '/images/pending/count')).body.count;
const panel = async (panelNo) => (await send('GET', `/orders/${ORDER}/panels/${panelNo}`)).body;
const fieldOf = (record, key) => record.fields.find((f) => f.key === key);

describe('Panel label photo', () => {
  let label;

  before(async () => {
    label = await upload({ panelNo: '1', deviceType: 'panel_label' });
    await setRead(label.id, { orderNo: ORDER, panelNo: '10', lot: '1' });
  });

  it('reports the mismatch with the selected panel', async () => {
    const { body } = await send('GET', `/images/${label.id}`);
    assert.deepEqual(body.labelMismatches, [{ key: 'panelNo', read: '10', selected: '1' }]);
  });

  it('"Seçili pano doğru" settles the mismatch for good and keeps the photo pending', async () => {
    const { status, body } = await send('POST', `/images/${label.id}/confirm-panel`);
    assert.equal(status, 200);
    assert.deepEqual(body.labelMismatches, []);
    assert.equal(body.status, 'extracted');
    assert.equal(fieldOf(body, 'panelNo').value, '10', 'the reading itself is kept');
    assert.equal(fieldOf(body, 'panelNo').reviewedValue, '1');
    assert.deepEqual((await send('GET', `/images/${label.id}`)).body.labelMismatches, []);
  });

  it('approves the label photo on its own: reviewed, off the queue, no device', async () => {
    const before = await pendingCount();
    const { status, body } = await send('POST', `/images/${label.id}/review`, {
      fields: { orderNo: ORDER, panelNo: '1', lot: '1', panoSira: '', typical: '' },
    });
    assert.equal(status, 200);
    assert.equal(body.status, 'reviewed');
    assert.equal(body.deviceId, null);
    // Read as 10, approved as the selected panel 1.
    assert.equal(fieldOf(body, 'panelNo').reviewStatus, 'corrected');
    assert.equal(fieldOf(body, 'panelNo').reviewedValue, '1');
    assert.equal(fieldOf(body, 'lot').reviewStatus, 'approved');
    assert.equal(await pendingCount(), before - 1);
    assert.equal((await panel('1')).deviceCount, 0);
  });

  it('refuses a second approval and a device photo', async () => {
    assert.equal((await send('POST', `/images/${label.id}/review`, { fields: {} })).body.error.code, 'IMAGE_ALREADY_REVIEWED');
    const breaker = await upload({ panelNo: '2' });
    const { status, body } = await send('POST', `/images/${breaker.id}/review`, { fields: {} });
    assert.equal(status, 400);
    assert.equal(body.error.code, 'IS_A_DEVICE');
    await send('DELETE', `/images/${breaker.id}`);
  });

  it('moves a label photo to the panel it names', async () => {
    const other = await upload({ panelNo: '1', deviceType: 'panel_label' });
    await setRead(other.id, { orderNo: ORDER, panelNo: '10' });
    const { status, body } = await send('POST', `/images/${other.id}/move`, { orderNo: ORDER, panelNo: '10' });
    assert.equal(status, 200);
    assert.equal(body.panelNo, '10');
    assert.deepEqual(body.labelMismatches, []);
    assert.equal(body.uploadBatch, null);
    assert.equal((await panel('10')).imageCount, 1);
    assert.equal((await panel('10')).pendingCount, 1);
  });

  it('does not move to an unknown panel or an approved photo', async () => {
    const other = await upload({ panelNo: '1', deviceType: 'panel_label' });
    const unknown = await send('POST', `/images/${other.id}/move`, { orderNo: ORDER, panelNo: '99' });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.error.code, 'PANEL_NOT_FOUND');
    assert.equal((await send('POST', `/images/${label.id}/move`, { orderNo: ORDER, panelNo: '10' })).status, 409);
  });
});

describe('Removing a photo', () => {
  it('deletes a pending photo, its fields and its files; the queue count drops', async () => {
    const photo = await upload({ panelNo: '3' });
    const before = await pendingCount();
    const files = await fs.readdir(uploadDir, { recursive: true });
    assert.equal(files.filter((f) => f.includes(photo.id)).length, 2);

    const { status } = await send('DELETE', `/images/${photo.id}`);
    assert.equal(status, 204);
    assert.equal(await pendingCount(), before - 1);
    assert.equal((await send('GET', `/images/${photo.id}`)).status, 404);
    const [{ n }] = await dataSource.query('SELECT COUNT(*) AS n FROM image_fields WHERE imageId = @0', [photo.id]);
    assert.equal(n, 0);
    const left = await fs.readdir(uploadDir, { recursive: true });
    assert.equal(left.filter((f) => f.includes(photo.id)).length, 0);
    assert.equal((await send('DELETE', `/images/${photo.id}`)).status, 404);
  });

  it('refuses an approved photo: it is the evidence behind its device', async () => {
    const photo = await upload({ panelNo: '2' });
    await send('POST', '/devices/commit', { imageId: photo.id, deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000101' } });
    const { status, body } = await send('DELETE', `/images/${photo.id}`);
    assert.equal(status, 409);
    assert.equal(body.error.code, 'IMAGE_ALREADY_REVIEWED');
  });

  it('takes back the ID No the removed photo suggested to its batch', async () => {
    const uploadBatch = crypto.randomUUID();
    const withId = await upload({ panelNo: '3', uploadBatch });
    const front = await upload({ panelNo: '3', uploadBatch });
    await setRead(withId.id, { idNo: 'OE/260000000102' });
    const { inferBatchMergeKey } = await import('../src/services/batchInference.js');
    await inferBatchMergeKey(uploadBatch, 'circuit_breaker');
    assert.equal(fieldOf((await send('GET', `/images/${front.id}`)).body, 'idNo').value, 'OE/260000000102');

    await send('DELETE', `/images/${withId.id}`);
    const after = fieldOf((await send('GET', `/images/${front.id}`)).body, 'idNo');
    assert.equal(after.value, null);
    assert.equal(after.inferred, false);
    await send('DELETE', `/images/${front.id}`);
  });
});

describe('Marking a panel as having no primary devices', () => {
  it('marks panel 3 empty: completed, and the report prints the notice row', async () => {
    const { status, body } = await send('PATCH', `/orders/${ORDER}/panels/3`, { isEmpty: true });
    assert.equal(status, 200);
    assert.equal(body.isEmpty, true);
    assert.equal(body.status, 'completed');
    const report = (await send('GET', `/orders/${ORDER}/report`)).body;
    assert.equal(report.panels.find((p) => p.panelNo === '3').isEmpty, true);
  });

  it('takes the mark back', async () => {
    const { body } = await send('PATCH', `/orders/${ORDER}/panels/3`, { isEmpty: false });
    assert.equal(body.isEmpty, false);
    assert.equal(body.status, 'not_started');
  });

  it('refuses a panel with a device', async () => {
    const { status, body } = await send('PATCH', `/orders/${ORDER}/panels/2`, { isEmpty: true });
    assert.equal(status, 409);
    assert.equal(body.error.code, 'PANEL_HAS_DEVICES');
    assert.equal((await panel('2')).isEmpty, false);
    assert.equal((await send('PATCH', `/orders/${ORDER}/panels/2`, { isEmpty: 'yes' })).status, 400);
  });

  it('clears the mark when a device is recorded in the panel', async () => {
    await send('PATCH', `/orders/${ORDER}/panels/3`, { isEmpty: true });
    const photo = await upload({ panelNo: '3' });
    const { status } = await send('POST', '/devices/commit', {
      imageId: photo.id,
      deviceType: 'circuit_breaker',
      fields: { idNo: 'OE/260000000103' },
    });
    assert.equal(status, 200);
    assert.equal((await panel('3')).isEmpty, false);
  });
});

describe('PATCH /api/devices/:id — correcting an approved device', () => {
  let device;
  let other;

  before(async () => {
    const photo = await upload({ panelNo: '1' });
    await setRead(photo.id, { idNo: 'OE/260000000201', ratedCurrent: '1600A', yellowLabel: '-QA1 -MCB01' });
    device = (
      await send('POST', '/devices/commit', {
        imageId: photo.id,
        deviceType: 'circuit_breaker',
        fields: { idNo: 'OE/260000000201', ratedCurrent: '1600A', yellowLabel: '-QA1 -MCB01', tag: 'QA1', designation: 'MCB01' },
      })
    ).body.device;
    const otherPhoto = await upload({ panelNo: '10' });
    other = (
      await send('POST', '/devices/commit', { imageId: otherPhoto.id, deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000202' } })
    ).body.device;
  });

  it('carries the score and note of the reading the value came from', async () => {
    const field = fieldOf(device, 'ratedCurrent');
    assert.equal(field.score, 90);
    assert.equal(field.note, 'Okuma notu');
    assert.equal(field.editedAt, null);
    assert.deepEqual(device.edits, {});
  });

  it('changes In: "Elle düzeltildi", the time of the change, and the report prints the new value', async () => {
    const { status, body } = await send('PATCH', `/devices/${device.id}`, { fields: { ratedCurrent: '2000A', idNo: device.mergeKey } });
    assert.equal(status, 200);
    assert.deepEqual(body.changed, ['ratedCurrent']);
    const field = fieldOf(body.device, 'ratedCurrent');
    assert.equal(field.value, '2000A');
    assert.equal(field.score, null);
    assert.equal(field.note, 'Elle düzeltildi');
    assert.equal(field.sourceImageId, null);
    assert.ok(field.editedAt);
    assert.deepEqual(Object.keys(body.device.edits), ['ratedCurrent']);
    assert.ok(Date.parse(body.device.updatedAt) >= Date.parse(device.updatedAt));

    const [edit] = await dataSource.query('SELECT * FROM device_edits WHERE deviceId = @0', [device.id]);
    assert.equal(edit.key, 'ratedCurrent');
    assert.equal(edit.previousValue, '1600A');
    assert.equal(edit.value, '2000A');

    const report = (await send('GET', `/orders/${ORDER}/report`)).body;
    const breaker = report.panels.find((p) => p.panelNo === '1').devices.circuit_breaker[0];
    assert.equal(breaker.ratedCurrent, '2000A');
  });

  it('edits columns and clears a value', async () => {
    const { body } = await send('PATCH', `/devices/${device.id}`, { fields: { designation: 'MCB02', yellowLabel: '' } });
    assert.deepEqual(body.changed.sort(), ['designation', 'yellowLabel']);
    assert.equal(body.device.designation, 'MCB02');
    assert.equal(body.device.yellowLabel, null);
    assert.ok(body.device.edits.designation);
    assert.ok(body.device.edits.yellowLabel);
  });

  it('changes the ID No when it is free, upper-cased like an approval', async () => {
    const { status, body } = await send('PATCH', `/devices/${device.id}`, { fields: { idNo: 'oe/260000000299' } });
    assert.equal(status, 200);
    assert.equal(body.device.mergeKey, 'OE/260000000299');
    assert.equal(fieldOf(body.device, 'idNo').value, 'OE/260000000299');
    device = body.device;
  });

  it('refuses an ID No of a device in another panel with the 409 of the approval', async () => {
    const { status, body } = await send('PATCH', `/devices/${device.id}`, { fields: { idNo: other.mergeKey, ratedCurrent: '9A' } });
    assert.equal(status, 409);
    assert.equal(body.error.code, 'DEVICE_EXISTS_IN_ANOTHER_PANEL');
    assert.equal(body.field, 'idNo');
    assert.deepEqual(body.existingDevice, { id: other.id, panelId: other.panelId, panelNo: '10', orderNo: ORDER });
    // Nothing of the request was written.
    const now = (await send('GET', `/devices/${device.id}`)).body;
    assert.equal(now.mergeKey, 'OE/260000000299');
    assert.equal(fieldOf(now, 'ratedCurrent').value, '2000A');
  });

  it('refuses an ID No of another device in the same panel', async () => {
    const photo = await upload({ panelNo: '1' });
    const sibling = (
      await send('POST', '/devices/commit', { imageId: photo.id, deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000203' } })
    ).body.device;
    const { status, body } = await send('PATCH', `/devices/${device.id}`, { fields: { idNo: sibling.mergeKey } });
    assert.equal(status, 409);
    assert.equal(body.error.code, 'DEVICE_EXISTS');
  });

  it('validates the values', async () => {
    const cases = [
      [{ idNo: '' }, 400, 'MERGE_KEY_REQUIRED'],
      [{ idNo: 'OE/12' }, 400, 'INVALID_MERGE_KEY'],
      [{ ratio: '5/1' }, 400, 'UNKNOWN_FIELD'],
      [{ tag: 'x'.repeat(51) }, 400, 'FIELD_TOO_LONG'],
    ];
    for (const [fields, status, code] of cases) {
      const res = await send('PATCH', `/devices/${device.id}`, { fields });
      assert.equal(res.status, status, code);
      assert.equal(res.body.error.code, code);
    }
    assert.equal((await send('PATCH', '/devices/999999', { fields: {} })).status, 404);
  });

  it('an unchanged request writes nothing', async () => {
    const [{ n: before }] = await dataSource.query('SELECT COUNT(*) AS n FROM device_edits');
    const { body } = await send('PATCH', `/devices/${device.id}`, { fields: { ratedCurrent: ' 2000A ' } });
    assert.deepEqual(body.changed, []);
    const [{ n: after }] = await dataSource.query('SELECT COUNT(*) AS n FROM device_edits');
    assert.equal(after, before);
  });
});

describe('GET /api/activity — what happened lately', () => {
  it('lists device and panel label events, newest first, with their order and panel', async () => {
    const { status, body } = await send('GET', '/activity?limit=50');
    assert.equal(status, 200);
    const times = body.map((e) => Date.parse(e.at));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
    for (const event of body) {
      assert.equal(event.orderNo, ORDER);
      assert.ok(event.panelNo);
    }
    const types = new Set(body.map((e) => e.type));
    for (const type of ['device_created', 'device_edited', 'label_read', 'label_approved']) assert.ok(types.has(type), type);

    const edit = body.find((e) => e.type === 'device_edited' && e.keys.includes('ratedCurrent'));
    assert.equal(edit.panelNo, '1');
    assert.match(edit.mergeKey, /^OE\//);
    const approved = body.find((e) => e.type === 'label_approved');
    assert.equal(approved.panelNo, '1');
    assert.ok(approved.imageId);
    // The label photo moved to panel 10 is listed where it is now.
    assert.ok(body.some((e) => e.type === 'label_read' && e.panelNo === '10'));
  });

  it('is limited, 8 by default', async () => {
    assert.equal((await send('GET', '/activity?limit=2')).body.length, 2);
    assert.ok((await send('GET', '/activity')).body.length <= 8);
    assert.equal((await send('GET', '/activity?limit=0')).status, 400);
    assert.equal((await send('GET', '/activity?limit=51')).status, 400);
  });

  it('reads the times as the instants they were written', async () => {
    const [latest] = (await send('GET', '/activity?limit=1')).body;
    // Written by this run moments ago: not hours off (the server and the database agree on UTC).
    assert.ok(Math.abs(Date.now() - Date.parse(latest.at)) < 10 * 60 * 1000, latest.at);
  });
});

describe('Order progress', () => {
  it('counts the completed panels and the incomplete devices of an order', async () => {
    const order = (await send('GET', `/orders/${ORDER}`)).body;
    const panels = (await send('GET', `/orders/${ORDER}/panels`)).body;
    assert.equal(order.completedPanelCount, panels.filter((p) => p.status === 'completed').length);
    assert.equal(order.incompleteDeviceCount, panels.reduce((sum, p) => sum + p.incompleteDeviceCount, 0));
  });
});
