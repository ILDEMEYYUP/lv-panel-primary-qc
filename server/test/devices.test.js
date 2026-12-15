import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { makeImage } from './fixtures.js';

// Diğer test dosyalarıyla paralel çalışabilmesi için ayrı bir veritabanı kullanılır.
const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lv-qc-devices-'));
process.env.UPLOAD_DIR = uploadDir;
// Görsel okuma bu testlerin konusu değil: anahtar yoksa model çağrılmaz, görsel "uploaded" kalır.
process.env.GEMINI_API_KEY = '';
process.env.DB_NAME = 'lv_panel_qc_devices_test';
const { createApp } = await import('../src/app.js');
const { dataSource } = await import('../src/db/dataSource.js');
const { dropDatabase, ensureDatabase } = await import('../src/db/admin.js');

let server;
let baseUrl;
const originalInfo = console.info;

before(async () => {
  await dropDatabase(process.env.DB_NAME);
  await ensureDatabase(process.env.DB_NAME);
  await dataSource.initialize();
  await dataSource.runMigrations();
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://localhost:${server.address().port}/api`;

  // Yükleme yalnızca kayıtlı sipariş/panoya yapılır.
  const post = (url, body) =>
    fetch(`${baseUrl}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post('/orders', { orderNo: '7024000001', customer: 'TEST', cubicleType: 'S8 SIVACON' })).status, 201);
  for (const panelNo of ['5', '11']) {
    assert.equal((await post('/orders/7024000001/panels', { panelNo })).status, 201);
  }
});

after(async () => {
  console.info = originalInfo;
  server?.close();
  if (dataSource.isInitialized) await dataSource.destroy();
  await dropDatabase(process.env.DB_NAME);
  await fs.rm(uploadDir, { recursive: true, force: true });
});

async function upload({ orderNo = '7024000001', panelNo = '11', deviceType = 'circuit_breaker' } = {}) {
  const form = new FormData();
  form.append('image', new Blob([await makeImage.goodJpeg()], { type: 'image/jpeg' }), 'foto.jpg');
  form.append('deviceType', deviceType);
  if (orderNo) form.append('orderNo', orderNo);
  if (panelNo) form.append('panelNo', panelNo);
  const res = await fetch(`${baseUrl}/images`, { method: 'POST', body: form });
  assert.equal(res.status, 201);
  return res.json();
}

async function commit(body) {
  const res = await fetch(`${baseUrl}/devices/commit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reviewedBy: 'E. İldem', ...body }),
  });
  return { status: res.status, body: await res.json() };
}

async function deviceCount(mergeKey) {
  const [row] = await dataSource.query('SELECT COUNT(*) AS n FROM devices WHERE mergeKey = @0', [mergeKey]);
  return row.n;
}

const valueOf = (device, key) => device.fields.find((f) => f.key === key)?.value;

describe('POST /api/devices/commit — merging photos of one device (§3.2)', () => {
  const ID = 'OE/260603600069';
  let front;

  it('creates the device from the first photo and fills what was given', async () => {
    front = await upload();
    const { status, body } = await commit({
      imageId: front.id,
      deviceType: 'circuit_breaker',
      fields: { yellowLabel: '-QA1 -LBB01', tag: 'QA1', designation: 'LBB01', idNo: ID, ratedCurrent: '5000A' },
    });
    assert.equal(status, 200);
    assert.equal(body.created, true);
    assert.deepEqual(body.conflicts, []);
    assert.deepEqual(body.filled.sort(), ['designation', 'idNo', 'ratedCurrent', 'tag', 'yellowLabel']);
    assert.deepEqual([body.device.tag, body.device.designation, body.device.yellowLabel], ['QA1', 'LBB01', '-QA1 -LBB01']);
    assert.equal(valueOf(body.device, 'ratedCurrent'), '5000A');
    assert.equal(body.device.fields.find((f) => f.key === 'idNo').sourceImageId, front.id);

    const image = await (await fetch(`${baseUrl}/images/${front.id}`)).json();
    assert.equal(image.status, 'reviewed');
    assert.equal(image.deviceId, body.device.id);
  });

  it('records a photo with only the ID No: the device is created and stays incomplete until filled', async () => {
    const ONLY_ID = 'OE/260000000501';
    const first = await commit({ imageId: (await upload()).id, deviceType: 'circuit_breaker', fields: { idNo: ONLY_ID } });
    assert.equal(first.status, 200);
    assert.equal(first.body.created, true);
    assert.equal(first.body.device.complete, false);
    assert.deepEqual(first.body.device.missingFields, ['tag', 'designation', 'ratedCurrent', 'productCode']);
    const incompleteInPanel = async () => {
      const panels = await (await fetch(`${baseUrl}/orders/7024000001/panels`)).json();
      const devices = await (await fetch(`${baseUrl}/orders/7024000001/panels/11/devices`)).json();
      return [panels.find((p) => p.panelNo === '11').incompleteDeviceCount, devices.filter((d) => d.complete === false).length];
    };
    const [countBefore, listedBefore] = await incompleteInPanel();
    assert.equal(countBefore, listedBefore);
    assert.ok(countBefore >= 1);

    // The PL prints tag and designation, not the yellow label they are read from; options are optional.
    const second = await commit({
      imageId: (await upload()).id,
      deviceType: 'circuit_breaker',
      fields: {
        idNo: ONLY_ID,
        yellowLabel: '-QA2 -LBB02',
        tag: 'QA2',
        designation: 'LBB02',
        ratedCurrent: '1000A',
        productCode: '3WA1110-3AE02-0AA0',
      },
    });
    assert.equal(second.body.created, false);
    assert.equal(second.body.device.complete, true);
    assert.deepEqual(second.body.device.missingFields, []);
    // The panel count uses the same rule in SQL.
    assert.deepEqual(await incompleteInPanel(), [countBefore - 1, listedBefore - 1]);
  });

  it('merges a second photo of the same device: one device, empty fields filled', async () => {
    const side = await upload();
    const { status, body } = await commit({
      imageId: side.id,
      deviceType: 'circuit_breaker',
      fields: { idNo: ID, productCode: '3WA1350-5FE61-1AA4', productOptions: 'Z B40 D80 F40 R30' },
    });
    assert.equal(status, 200);
    assert.equal(body.created, false);
    assert.equal(await deviceCount(ID), 1);
    assert.deepEqual(body.filled.sort(), ['productCode', 'productOptions']);
    assert.deepEqual(body.conflicts, []);
    // Values from the first photo are still there.
    assert.equal(valueOf(body.device, 'ratedCurrent'), '5000A');
    assert.equal(valueOf(body.device, 'productCode'), '3WA1350-5FE61-1AA4');
  });

  it('does not overwrite a conflicting value: reports it and still succeeds', async () => {
    const third = await upload();
    const { status, body } = await commit({
      imageId: third.id,
      deviceType: 'circuit_breaker',
      fields: { idNo: ID, ratedCurrent: '500OA', designation: 'LBB01', productCode: '3WA1350-5FE61-1AA4' },
    });
    assert.equal(status, 200);
    assert.equal(await deviceCount(ID), 1);
    assert.deepEqual(body.filled, []);
    assert.deepEqual(body.conflicts, [{ key: 'ratedCurrent', existing: '5000A', incoming: '500OA' }]);
    assert.equal(valueOf(body.device, 'ratedCurrent'), '5000A');
  });

  it('records the review on every image field: approved when unchanged, corrected otherwise', async () => {
    const rows = await dataSource.query(
      'SELECT [key], reviewStatus, reviewedValue, reviewedBy FROM image_fields WHERE imageId = @0',
      [front.id],
    );
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    // Nothing was extracted (OCR not wired): typed values are corrections, untouched empties are approved.
    assert.equal(byKey.idNo.reviewStatus, 'corrected');
    assert.equal(byKey.idNo.reviewedValue, ID);
    assert.equal(byKey.productCode.reviewStatus, 'approved');
    assert.equal(byKey.productCode.reviewedValue, null);
    assert.ok(rows.every((r) => r.reviewedBy === 'E. İldem'));
  });

  it('refuses to review the same image twice', async () => {
    const { status, body } = await commit({ imageId: front.id, deviceType: 'circuit_breaker', fields: { idNo: ID } });
    assert.equal(status, 409);
    assert.equal(body.error.code, 'IMAGE_ALREADY_REVIEWED');
  });
});

describe('POST /api/devices/commit — device in another panel', () => {
  const ID = 'OE/260603600079';
  let deviceId;

  it('answers 409 with the existing device and changes nothing', async () => {
    deviceId = (await commit({ imageId: (await upload({ panelNo: '5' })).id, deviceType: 'circuit_breaker', fields: { idNo: ID } }))
      .body.device.id;

    const elsewhere = await upload({ panelNo: '11' });
    const { status, body } = await commit({ imageId: elsewhere.id, deviceType: 'circuit_breaker', fields: { idNo: ID, tag: 'QA1' } });
    assert.equal(status, 409);
    assert.equal(body.error.code, 'DEVICE_EXISTS_IN_ANOTHER_PANEL');
    assert.deepEqual({ ...body.existingDevice, panelId: undefined }, { id: deviceId, panelId: undefined, panelNo: '5', orderNo: '7024000001' });

    // The transaction rolled back: the image is still pending and the device was not touched.
    const image = await (await fetch(`${baseUrl}/images/${elsewhere.id}`)).json();
    assert.deepEqual([image.status, image.deviceId], ['uploaded', null]);
    assert.equal((await (await fetch(`${baseUrl}/devices/${deviceId}`)).json()).tag, null);
  });

  it('moves the device when the same request comes back with confirmMove', async () => {
    const logged = [];
    console.info = (line) => logged.push(line);
    const elsewhere = await upload({ panelNo: '11' });
    const { status, body } = await commit({
      imageId: elsewhere.id, deviceType: 'circuit_breaker', fields: { idNo: ID, tag: 'QA1' }, confirmMove: true,
    });
    console.info = originalInfo;

    assert.equal(status, 200);
    assert.equal(body.moved, true);
    assert.equal(body.device.id, deviceId);
    assert.equal((await (await fetch(`${baseUrl}/devices/${deviceId}`)).json()).panelNo, '11');
    assert.match(logged.join('\n'), /moved device .* by E\. İldem/);
  });
});

describe('POST /api/devices/commit — merge key and validation', () => {
  async function expect400(fields, code, field, extra = {}) {
    const image = await upload();
    const { status, body } = await commit({ imageId: image.id, deviceType: 'circuit_breaker', fields, ...extra });
    assert.equal(status, 400);
    assert.equal(body.error.code, code);
    if (field) assert.equal(body.field, field);
  }

  it('requires the merge key and says which field', async () => {
    await expect400({ tag: 'QA1' }, 'MERGE_KEY_REQUIRED', 'idNo');
    await expect400({ idNo: '   ' }, 'MERGE_KEY_REQUIRED', 'idNo');
  });

  it('checks the merge key format and says which field', async () => {
    await expect400({ idNo: 'OE260602500081' }, 'INVALID_MERGE_KEY', 'idNo');
    await expect400({ idNo: 'OE/2606036000' }, 'INVALID_MERGE_KEY', 'idNo');
    const ct = await upload({ deviceType: 'current_transformer' });
    const res = await commit({ imageId: ct.id, deviceType: 'current_transformer', fields: { serialNumber: '26 06' } });
    assert.deepEqual([res.status, res.body.field], [400, 'serialNumber']);
  });

  it('normalises the ID No to upper case', async () => {
    const image = await upload();
    const { body } = await commit({ imageId: image.id, deviceType: 'circuit_breaker', fields: { idNo: ' oe/260000000999 ' } });
    assert.equal(body.device.mergeKey, 'OE/260000000999');
  });

  it('rejects unknown fields, an invalid reviewer, a type mismatch and non-devices', async () => {
    await expect400({ idNo: 'OE/260000000998', mlfb: 'x' }, 'UNKNOWN_FIELD', 'mlfb');
    await expect400({ idNo: 'OE/260000000998' }, 'INVALID_REVIEWER', undefined, { reviewedBy: 'x'.repeat(101) });
    await expect400({ idNo: 'OE/260000000998' }, 'INVALID_REVIEWER', undefined, { reviewedBy: 42 });

    const ct = await upload({ deviceType: 'current_transformer' });
    const mismatch = await commit({ imageId: ct.id, deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000998' } });
    assert.equal(mismatch.body.error.code, 'DEVICE_TYPE_MISMATCH');

    const label = await upload({ deviceType: 'panel_label' });
    const notDevice = await commit({ imageId: label.id, deviceType: 'panel_label', fields: { orderNo: '7024000001' } });
    assert.equal(notDevice.body.error.code, 'NOT_A_DEVICE');
  });

  it('records the review without a reviewer name: there is no sign-in yet', async () => {
    const image = await upload();
    const res = await fetch(`${baseUrl}/devices/commit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageId: image.id, deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000997' } }),
    });
    assert.equal(res.status, 200);
    const rows = await dataSource.query('SELECT DISTINCT reviewedBy FROM image_fields WHERE imageId = @0', [image.id]);
    assert.deepEqual(rows, [{ reviewedBy: null }]);
  });

  it('keeps devices of different types apart even with the same number', async () => {
    const ct = await upload({ deviceType: 'current_transformer' });
    const relay = await upload({ deviceType: 'relay' });
    const a = await commit({ imageId: ct.id, deviceType: 'current_transformer', fields: { serialNumber: '26000777' } });
    const b = await commit({ imageId: relay.id, deviceType: 'relay', fields: { serialNumber: '26000777' } });
    assert.deepEqual([a.body.created, b.body.created], [true, true]);
    assert.notEqual(a.body.device.id, b.body.device.id);
  });

  it('creates one device when two photos of a new device are approved at the same time', async () => {
    const [x, y] = await Promise.all([upload(), upload()]);
    const ID = 'OE/260000000555';
    const results = await Promise.all([
      commit({ imageId: x.id, deviceType: 'circuit_breaker', fields: { idNo: ID, ratedCurrent: '1000A' } }),
      commit({ imageId: y.id, deviceType: 'circuit_breaker', fields: { idNo: ID, ratedCurrent: '1000A' } }),
    ]);
    assert.deepEqual(results.map((r) => r.status), [200, 200]);
    assert.deepEqual(results.map((r) => r.body.created).sort(), [false, true]);
    assert.equal(await deviceCount(ID), 1);
  });
});

describe('POST /api/devices/commit — resolving conflicts', () => {
  const ID = 'OE/260603600500';
  const fields = { idNo: ID, ratedCurrent: '2500A', productCode: '3WA1225-4FE02-0AA0' };
  let second;

  before(async () => {
    const first = await upload();
    await commit({
      imageId: first.id,
      deviceType: 'circuit_breaker',
      fields: { idNo: ID, ratedCurrent: '1000A', productCode: '3WA1110-4AE02-0AA0' },
    });
  });

  it('keeps the recorded value by default and when resolved as existing', async () => {
    second = await upload();
    const { status, body } = await commit({
      imageId: second.id,
      deviceType: 'circuit_breaker',
      fields,
      resolveConflicts: { productCode: 'existing' },
    });
    assert.equal(status, 200);
    assert.deepEqual(body.overwritten, []);
    assert.deepEqual(body.conflicts.map((c) => c.key), ['ratedCurrent', 'productCode']);
    assert.equal(valueOf(body.device, 'ratedCurrent'), '1000A');
  });

  it('writes the incoming value when the same request comes back resolved as incoming', async () => {
    const { status, body } = await commit({
      imageId: second.id,
      deviceType: 'circuit_breaker',
      fields,
      resolveConflicts: { ratedCurrent: 'incoming' },
    });
    assert.equal(status, 200);
    assert.deepEqual(body.overwritten, ['ratedCurrent']);
    assert.deepEqual(body.conflicts, [{ key: 'productCode', existing: '3WA1110-4AE02-0AA0', incoming: '3WA1225-4FE02-0AA0' }]);
    assert.equal(valueOf(body.device, 'ratedCurrent'), '2500A');
    assert.equal(body.device.fields.find((f) => f.key === 'ratedCurrent').sourceImageId, second.id);
    assert.equal(valueOf(body.device, 'productCode'), '3WA1110-4AE02-0AA0');
    assert.equal(await deviceCount(ID), 1);
  });

  it('does not reopen a reviewed image without a resolution or for another device', async () => {
    const again = await commit({ imageId: second.id, deviceType: 'circuit_breaker', fields });
    assert.deepEqual([again.status, again.body.error.code], [409, 'IMAGE_ALREADY_REVIEWED']);

    const otherId = 'OE/260603600501';
    const other = await commit({
      imageId: second.id,
      deviceType: 'circuit_breaker',
      fields: { ...fields, idNo: otherId },
      resolveConflicts: { ratedCurrent: 'incoming' },
    });
    assert.deepEqual([other.status, other.body.error.code], [409, 'IMAGE_ALREADY_REVIEWED']);
    assert.equal(await deviceCount(otherId), 0);
  });

  it('rejects an invalid resolution and says which field', async () => {
    const image = await upload();
    const bad = await commit({
      imageId: image.id,
      deviceType: 'circuit_breaker',
      fields: { idNo: ID },
      resolveConflicts: { ratedCurrent: 'both' },
    });
    assert.deepEqual([bad.status, bad.body.error.code, bad.body.field], [400, 'INVALID_RESOLUTION', 'ratedCurrent']);
    const unknown = await commit({
      imageId: image.id,
      deviceType: 'circuit_breaker',
      fields: { idNo: ID },
      resolveConflicts: { ratio: 'incoming' },
    });
    assert.deepEqual([unknown.status, unknown.body.error.code], [400, 'UNKNOWN_FIELD']);
  });
});

describe('POST /api/devices/commit with deviceId — adding a photo to an existing device', () => {
  const ID = 'OE/260000000701';
  let device;

  before(async () => {
    const { body } = await commit({
      imageId: (await upload()).id,
      deviceType: 'circuit_breaker',
      fields: { idNo: ID, ratedCurrent: '1600A' },
    });
    device = body.device;
  });

  it('adds a photo without an ID No to the chosen device', async () => {
    const front = await upload();
    const { status, body } = await commit({
      imageId: front.id,
      deviceType: 'circuit_breaker',
      deviceId: device.id,
      fields: { yellowLabel: '-QA7 -LBB07', tag: 'QA7', designation: 'LBB07', idNo: '' },
    });
    assert.equal(status, 200);
    assert.equal(body.created, false);
    assert.equal(body.device.id, device.id);
    assert.equal(body.device.mergeKey, ID);
    assert.deepEqual(body.filled.sort(), ['designation', 'tag', 'yellowLabel']);
    assert.equal(body.device.yellowLabel, '-QA7 -LBB07');
    assert.equal(valueOf(body.device, 'ratedCurrent'), '1600A');
    const image = await (await fetch(`${baseUrl}/images/${front.id}`)).json();
    assert.deepEqual([image.status, image.deviceId], ['reviewed', device.id]);
  });

  it('counts a device with tag and designation typed by hand as complete, without a yellow label', async () => {
    const { status, body } = await commit({
      imageId: (await upload()).id,
      deviceType: 'circuit_breaker',
      fields: {
        idNo: 'OE/260000000704',
        tag: 'QA1',
        designation: 'LBB09',
        ratedCurrent: '1000A',
        productCode: '3WA1110-3AE02-0AA0',
      },
    });
    assert.equal(status, 200);
    assert.equal(body.device.yellowLabel, null);
    assert.deepEqual([body.device.complete, body.device.missingFields], [true, []]);
  });

  it('completes a device with a photo that shows only the yellow label, and takes it off the queue', async () => {
    const ID_C = 'OE/260000000703';
    const { body: created } = await commit({
      imageId: (await upload()).id,
      deviceType: 'circuit_breaker',
      fields: { idNo: ID_C, ratedCurrent: '1000A', productCode: '3WA1110-3AE02-0AA0' },
    });
    assert.deepEqual(created.device.missingFields, ['tag', 'designation']);

    // The model read a partial ID No on the front: with a chosen device it is replaced, not rejected.
    const front = await upload();
    const { status, body } = await commit({
      imageId: front.id,
      deviceType: 'circuit_breaker',
      deviceId: created.device.id,
      fields: { yellowLabel: '-QA3 -LBB03', tag: 'QA3', designation: 'LBB03', idNo: 'OE/260921' },
    });
    assert.equal(status, 200);
    assert.equal(body.device.yellowLabel, '-QA3 -LBB03');
    assert.deepEqual([body.device.complete, body.device.missingFields], [true, []]);

    const image = await (await fetch(`${baseUrl}/images/${front.id}`)).json();
    assert.deepEqual([image.status, image.deviceId], ['reviewed', created.device.id]);
    assert.equal(image.fields.find((f) => f.key === 'idNo').reviewedValue, ID_C);
    const pending = await (await fetch(`${baseUrl}/images/pending`)).json();
    assert.ok(!pending.some((p) => p.id === front.id));
  });

  it('keeps the conflict resolution working for a chosen device', async () => {
    const request = {
      imageId: (await upload()).id,
      deviceType: 'circuit_breaker',
      deviceId: device.id,
      fields: { ratedCurrent: '2000A' },
    };
    const first = await commit(request);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.conflicts, [{ key: 'ratedCurrent', existing: '1600A', incoming: '2000A' }]);

    console.info = () => {};
    const resolved = await commit({ ...request, resolveConflicts: { ratedCurrent: 'incoming' } });
    console.info = originalInfo;
    assert.equal(resolved.status, 200);
    assert.deepEqual(resolved.body.overwritten, ['ratedCurrent']);
    assert.equal(valueOf(resolved.body.device, 'ratedCurrent'), '2000A');
  });

  it('accepts the same ID No but refuses a different one, naming the field', async () => {
    const same = await commit({ imageId: (await upload()).id, deviceType: 'circuit_breaker', deviceId: device.id, fields: { idNo: ID.toLowerCase() } });
    assert.equal(same.status, 200);

    const other = await commit({
      imageId: (await upload()).id,
      deviceType: 'circuit_breaker',
      deviceId: device.id,
      fields: { idNo: 'OE/260000000702', ratedCurrent: '630A' },
    });
    assert.equal(other.status, 400);
    assert.equal(other.body.error.code, 'MERGE_KEY_MISMATCH');
    assert.deepEqual([other.body.field, other.body.deviceMergeKey], ['idNo', ID]);
    assert.equal(await deviceCount('OE/260000000702'), 0);
  });

  it('refuses a device of another panel or type, an unknown device and a bad id', async () => {
    const elsewhere = await commit({ imageId: (await upload({ panelNo: '5' })).id, deviceType: 'circuit_breaker', deviceId: device.id, fields: {} });
    assert.deepEqual([elsewhere.status, elsewhere.body.error.code], [400, 'DEVICE_NOT_IN_PANEL']);

    const ct = await commit({ imageId: (await upload({ deviceType: 'current_transformer' })).id, deviceType: 'current_transformer', deviceId: device.id, fields: {} });
    assert.deepEqual([ct.status, ct.body.error.code], [400, 'DEVICE_TYPE_MISMATCH']);

    const unknown = await commit({ imageId: (await upload()).id, deviceType: 'circuit_breaker', deviceId: 999999, fields: {} });
    assert.deepEqual([unknown.status, unknown.body.error.code], [404, 'DEVICE_NOT_FOUND']);

    const bad = await commit({ imageId: (await upload()).id, deviceType: 'circuit_breaker', deviceId: '12', fields: {} });
    assert.deepEqual([bad.status, bad.body.error.code], [400, 'INVALID_DEVICE_ID']);
  });
});

describe('POST /api/devices/commit with imageIds — one device from photos approved together', () => {
  const sourceOf = (device, key) => device.fields.find((f) => f.key === key)?.sourceImageId;
  const imageOf = async (id) => (await fetch(`${baseUrl}/images/${id}`)).json();
  const pendingCount = async () => (await (await fetch(`${baseUrl}/images/pending/count`)).json()).count;

  it('records the front, back and side as one device, each value from its photo, and clears the queue', async () => {
    const [front, back, side] = [await upload(), await upload(), await upload()];
    const pendingBefore = await pendingCount();
    const ID = 'OE/260000000901';
    const { status, body } = await commit({
      imageIds: [front.id, back.id, side.id],
      deviceType: 'circuit_breaker',
      fields: {
        yellowLabel: '-QA1 -LBB09',
        tag: 'QA1',
        designation: 'LBB09',
        idNo: ID,
        ratedCurrent: '5000A',
        productCode: '3WA1350-5FE61-1AA4',
      },
      sources: {
        yellowLabel: front.id,
        tag: front.id,
        designation: front.id,
        idNo: back.id,
        ratedCurrent: front.id,
        productCode: side.id,
      },
    });
    assert.equal(status, 200);
    assert.equal(body.created, true);
    assert.equal(await deviceCount(ID), 1);
    assert.equal(body.device.complete, true);
    assert.equal(sourceOf(body.device, 'idNo'), back.id);
    assert.equal(sourceOf(body.device, 'productCode'), side.id);
    assert.equal(sourceOf(body.device, 'ratedCurrent'), front.id);

    for (const image of [front, back, side]) {
      const stored = await imageOf(image.id);
      assert.deepEqual([stored.status, stored.deviceId], ['reviewed', body.device.id]);
      assert.equal(stored.fields.find((f) => f.key === 'idNo').reviewedValue, ID);
    }
    assert.equal(await pendingCount(), pendingBefore - 3);
  });

  it('credits a value without a named source to the first photo', async () => {
    const [first, second] = [await upload(), await upload()];
    const { body } = await commit({
      imageIds: [first.id, second.id],
      deviceType: 'circuit_breaker',
      fields: { idNo: 'OE/260000000902', ratedCurrent: '1000A' },
    });
    assert.equal(sourceOf(body.device, 'ratedCurrent'), first.id);
  });

  it('still asks before moving a device of another panel, and moves the whole group on confirmation', async () => {
    const ID = 'OE/260000000903';
    await commit({ imageId: (await upload({ panelNo: '5' })).id, deviceType: 'circuit_breaker', fields: { idNo: ID } });
    const ids = [(await upload()).id, (await upload()).id];
    const refused = await commit({ imageIds: ids, deviceType: 'circuit_breaker', fields: { idNo: ID } });
    assert.deepEqual([refused.status, refused.body.error.code], [409, 'DEVICE_EXISTS_IN_ANOTHER_PANEL']);
    // Nothing was written: both photos still wait.
    for (const id of ids) assert.equal((await imageOf(id)).status, 'uploaded');

    const moved = await commit({ imageIds: ids, deviceType: 'circuit_breaker', fields: { idNo: ID }, confirmMove: true });
    assert.equal(moved.body.moved, true);
    for (const id of ids) assert.equal((await imageOf(id)).deviceId, moved.body.device.id);
  });

  it('keeps "Yeniyi yaz" working for the group', async () => {
    const ID = 'OE/260000000904';
    await commit({ imageId: (await upload()).id, deviceType: 'circuit_breaker', fields: { idNo: ID, ratedCurrent: '1000A' } });
    const request = {
      imageIds: [(await upload()).id, (await upload()).id],
      deviceType: 'circuit_breaker',
      fields: { idNo: ID, ratedCurrent: '1600A' },
    };
    const first = await commit(request);
    assert.deepEqual(first.body.conflicts, [{ key: 'ratedCurrent', existing: '1000A', incoming: '1600A' }]);
    const resolved = await commit({ ...request, resolveConflicts: { ratedCurrent: 'incoming' } });
    assert.equal(resolved.status, 200);
    assert.equal(valueOf(resolved.body.device, 'ratedCurrent'), '1600A');
    assert.equal(sourceOf(resolved.body.device, 'ratedCurrent'), request.imageIds[0]);
  });

  it('refuses a group with a reviewed photo, photos of two panels or two types, and bad ids or sources', async () => {
    const reviewed = await upload();
    await commit({ imageId: reviewed.id, deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000905' } });
    const fresh = await upload();
    const mixed = await commit({ imageIds: [fresh.id, reviewed.id], deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000905' } });
    assert.deepEqual([mixed.status, mixed.body.error.code], [409, 'IMAGE_ALREADY_REVIEWED']);
    assert.equal((await imageOf(fresh.id)).status, 'uploaded');

    const otherPanel = await upload({ panelNo: '5' });
    const panels = await commit({ imageIds: [fresh.id, otherPanel.id], deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000906' } });
    assert.deepEqual([panels.status, panels.body.error.code], [400, 'IMAGES_IN_DIFFERENT_PANELS']);

    const ct = await upload({ deviceType: 'current_transformer' });
    const types = await commit({ imageIds: [fresh.id, ct.id], deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000906' } });
    assert.deepEqual([types.status, types.body.error.code], [400, 'DEVICE_TYPE_MISMATCH']);

    const unknown = await commit({
      imageIds: [fresh.id, '00000000-0000-0000-0000-000000000000'],
      deviceType: 'circuit_breaker',
      fields: { idNo: 'OE/260000000906' },
    });
    assert.deepEqual([unknown.status, unknown.body.error.code], [404, 'IMAGE_NOT_FOUND']);

    for (const imageIds of [[], [fresh.id, fresh.id], 'x']) {
      const bad = await commit({ imageIds, deviceType: 'circuit_breaker', fields: { idNo: 'OE/260000000906' } });
      assert.deepEqual([bad.status, bad.body.error.code], [400, 'INVALID_IMAGE_IDS'], JSON.stringify(imageIds));
    }
    const badSource = await commit({
      imageIds: [fresh.id],
      deviceType: 'circuit_breaker',
      fields: { idNo: 'OE/260000000906' },
      sources: { idNo: ct.id },
    });
    assert.deepEqual([badSource.status, badSource.body.error.code, badSource.body.field], [400, 'INVALID_SOURCE', 'idNo']);
    // None of the refusals touched the photo.
    assert.equal((await imageOf(fresh.id)).status, 'uploaded');
  });
});
