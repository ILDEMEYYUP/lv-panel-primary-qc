import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { makeImage } from './fixtures.js';

// Diğer test dosyalarıyla paralel çalışabilmesi için ayrı bir veritabanı kullanılır.
const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lv-qc-orders-'));
process.env.UPLOAD_DIR = uploadDir;
// Görsel okuma bu testlerin konusu değil: anahtar yoksa model çağrılmaz, görsel "uploaded" kalır.
process.env.GEMINI_API_KEY = '';
process.env.DB_NAME = 'lv_panel_qc_orders_test';
const { createApp } = await import('../src/app.js');
const { dataSource } = await import('../src/db/dataSource.js');
const { dropDatabase, ensureDatabase } = await import('../src/db/admin.js');
const { default: demoOrder } = await import('../src/db/seeds/demo.js');
const { seedOrder } = await import('../src/db/seeds/seedOrder.js');

let server;
let baseUrl;

before(async () => {
  await dropDatabase(process.env.DB_NAME);
  await ensureDatabase(process.env.DB_NAME);
  await dataSource.initialize();
  await dataSource.runMigrations();
  await dataSource.transaction((manager) => seedOrder(manager, demoOrder));

  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://localhost:${server.address().port}/api`;

  for (const [orderNo, panelNos] of [['7024000002', ['1']], ['7024000003', ['1', '2']]]) {
    assert.equal((await post('/orders', { orderNo, customer: 'TEST', cubicleType: 'S8 SIVACON' })).status, 201);
    for (const panelNo of panelNos) assert.equal((await post(`/orders/${orderNo}/panels`, { panelNo })).status, 201);
  }
});

after(async () => {
  server?.close();
  if (dataSource.isInitialized) await dataSource.destroy();
  await dropDatabase(process.env.DB_NAME);
  await fs.rm(uploadDir, { recursive: true, force: true });
});

async function get(urlPath) {
  const res = await fetch(`${baseUrl}${urlPath}`);
  return { status: res.status, body: await res.json() };
}

async function post(urlPath, body) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function upload({ orderNo, panelNo, deviceType = 'circuit_breaker' }) {
  const form = new FormData();
  form.append('image', new Blob([await makeImage.goodJpeg()], { type: 'image/jpeg' }), 'foto.jpg');
  form.append('deviceType', deviceType);
  if (orderNo) form.append('orderNo', orderNo);
  if (panelNo) form.append('panelNo', panelNo);
  const res = await fetch(`${baseUrl}/images`, { method: 'POST', body: form });
  assert.equal(res.status, 201);
  return res.json();
}

// TypeORM her SQL sorgusunu logger.logQuery'den geçirir; sayarak N+1 olmadığı doğrulanır.
async function countQueries(fn) {
  const original = dataSource.logger;
  let count = 0;
  dataSource.logger = new Proxy(original, {
    get: (target, prop) => (prop === 'logQuery' ? () => { count++; } : target[prop]),
  });
  try {
    await fn();
  } finally {
    dataSource.logger = original;
  }
  return count;
}

describe('GET /api/orders', () => {
  it('lists orders with panel, device and pending counts', async () => {
    const { status, body } = await get('/orders');
    assert.equal(status, 200);
    const demo = body.find((o) => o.orderNo === '7024000001');
    assert.deepEqual(
      { ...demo, createdAt: undefined },
      {
        orderNo: '7024000001',
        customer: 'DEMO-MSB01',
        cubicleType: 'S8 SIVACON',
        controlledBy: null,
        panelCount: 16,
        // Every panel has its devices complete, or is marked empty (panel 3).
        completedPanelCount: 16,
        deviceCount: 31,
        incompleteDeviceCount: 0,
        imageCount: 0,
        pendingCount: 0,
        status: 'completed',
        createdAt: undefined,
      },
    );
  });

  it('searches order number and customer, treating % and _ literally', async () => {
    assert.deepEqual((await get('/orders?q=demo-msb')).body.map((o) => o.orderNo), ['7024000001']);
    assert.deepEqual((await get('/orders?q=4000001')).body.map((o) => o.orderNo), ['7024000001']);
    assert.deepEqual((await get('/orders?q=%25')).body, []);
    assert.deepEqual((await get('/orders?q=DEMO_MSB')).body, []);
  });

  it('reads all counts in one query, however many orders there are', async () => {
    await upload({ orderNo: '7024000002', panelNo: '1' });
    await upload({ orderNo: '7024000003', panelNo: '1' });
    assert.equal(await countQueries(() => get('/orders')), 1);
  });

  it('returns one order or 404', async () => {
    assert.equal((await get('/orders/7024000001')).body.panelCount, 16);
    const missing = await get('/orders/9999999999');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, 'ORDER_NOT_FOUND');
  });
});

describe('GET /api/orders/:orderNo/panels', () => {
  it('lists panels in PL order with their counts and status', async () => {
    const { body } = await get('/orders/7024000001/panels');
    assert.equal(body.length, 16);
    assert.deepEqual(body.slice(0, 4).map((p) => [p.panelNo, p.deviceCount, p.isEmpty, p.status]), [
      ['1', 2, false, 'completed'],
      ['2', 2, false, 'completed'],
      ['3', 0, true, 'completed'],
      ['4', 5, false, 'completed'],
    ]);
    assert.deepEqual(body.slice(-2).map((p) => p.panelNo), ['15.MA001', '15.PA001']);
  });

  it('keeps a panel and its order in progress while a device misses a report field', async () => {
    const blank = (value) =>
      dataSource.query(
        `UPDATE d SET designation = @0 FROM devices d JOIN panels p ON p.id = d.panelId JOIN orders o ON o.id = p.orderId
         WHERE o.orderNo = '7024000001' AND p.panelNo = '2' AND d.deviceType = 'circuit_breaker'`,
        [value],
      );
    const panel2 = async () => (await get('/orders/7024000001/panels')).body.find((p) => p.panelNo === '2');
    await blank(null);
    try {
      assert.deepEqual([(await panel2()).incompleteDeviceCount, (await panel2()).status], [1, 'in_progress']);
      assert.equal((await get('/orders/7024000001')).body.status, 'in_progress');
    } finally {
      await blank('MCB02');
    }
    assert.equal((await panel2()).status, 'completed');
  });

  it('reads the panel list in one query after the order check', async () => {
    assert.equal(await countQueries(() => get('/orders/7024000001/panels')), 2);
  });

  it('returns a single panel with its order, or 404', async () => {
    const { body } = await get('/orders/7024000001/panels/15.MA001');
    assert.equal(body.panelNo, '15.MA001');
    assert.equal(body.order.customer, 'DEMO-MSB01');
    assert.equal((await get('/orders/7024000001/panels/99')).body.error.code, 'PANEL_NOT_FOUND');
    assert.equal((await get('/orders/9999999999/panels')).status, 404);
  });
});

describe('panel images and devices', () => {
  it('lists the panel images newest first, with fields and file url', async () => {
    const first = await upload({ orderNo: '7024000001', panelNo: '4' });
    const second = await upload({ orderNo: '7024000001', panelNo: '4', deviceType: 'current_transformer' });
    const { body } = await get('/orders/7024000001/panels/4/images');
    assert.deepEqual(body.map((i) => i.id), [second.id, first.id]);
    assert.equal(body[0].file.url, `/api/images/${second.id}/file`);
    assert.equal(body[0].fields.length, 4);
    assert.equal(body[0].file.name, undefined);

    const panel = (await get('/orders/7024000001/panels/4')).body;
    assert.deepEqual([panel.imageCount, panel.pendingCount, panel.status], [2, 2, 'in_progress']);
  });

  it('lists the panel devices with tag/designation columns and their fields', async () => {
    const { body } = await get('/orders/7024000001/panels/4/devices');
    assert.deepEqual(body.map((d) => [d.deviceType, d.designation]), [
      ['circuit_breaker', 'FCB01'],
      ['current_transformer', 'BC01'],
      ['current_transformer', 'BC03'],
      ['current_transformer', 'BC04'],
      ['relay', 'XG104'],
    ]);
    assert.equal(body[0].tag, 'QA1');
    assert.deepEqual(body[0].fields.map((f) => f.key), ['idNo', 'ratedCurrent', 'productCode', 'productOptions']);
  });

  it('reads panel devices and images with their fields without a query per row', async () => {
    // Pano araması + kayıtlar ve alanları tek join'li sorguda: satır sayısından bağımsız olarak 2. Devices add one
    // query for their photos' readings (the score of each value), also whatever their number.
    assert.equal(await countQueries(() => get('/orders/7024000001/panels/4/devices')), 3);
    assert.equal(await countQueries(() => get('/orders/7024000001/panels/4/images')), 2);
  });

  it('returns a device by id with its panel and order, or 404', async () => {
    const [device] = (await get('/orders/7024000001/panels/4/devices')).body;
    const { body } = await get(`/devices/${device.id}`);
    assert.deepEqual([body.orderNo, body.panelNo, body.designation], ['7024000001', '4', 'FCB01']);
    assert.equal((await get('/devices/999999')).status, 404);
    assert.equal((await get('/devices/abc')).status, 404);
  });
});

describe('GET /api/images/pending', () => {
  it('lists pending images across orders, newest first, and counts them', async () => {
    const latest = await upload({ orderNo: '7024000003', panelNo: '2' });
    const { body } = await get('/images/pending');
    assert.equal(body[0].id, latest.id);
    assert.deepEqual([body[0].orderNo, body[0].panelNo, body[0].status], ['7024000003', '2', 'uploaded']);
    assert.equal(body[0].file.url, `/api/images/${latest.id}/file`);
    assert.equal((await get('/images/pending/count')).body.count, body.length);
  });

  it('drops reviewed images from the queue', async () => {
    const before = (await get('/images/pending/count')).body.count;
    const [top] = (await get('/images/pending')).body;
    await dataSource.query("UPDATE images SET status = 'reviewed' WHERE id = @0", [top.id]);
    assert.equal((await get('/images/pending/count')).body.count, before - 1);
    assert.equal((await get('/images/pending')).body.some((i) => i.id === top.id), false);
  });

  it('validates limit', async () => {
    assert.equal((await get('/images/pending?limit=1')).body.length, 1);
    assert.equal((await get('/images/pending?limit=0')).body.error.code, 'INVALID_LIMIT');
    assert.equal((await get('/images/pending?limit=abc')).status, 400);
  });
});

describe('POST /api/orders', () => {
  const order = { orderNo: '7024064430', customer: 'GVX25-TEST', cubicleType: 'S8 SIVACON', controlledBy: 'E. İldem' };

  it('registers an order with its report header', async () => {
    const { status, body } = await post('/orders', { ...order, customer: '  GVX25-TEST  ' });
    assert.equal(status, 201);
    assert.deepEqual(
      [body.orderNo, body.customer, body.cubicleType, body.controlledBy, body.panelCount, body.status],
      ['7024064430', 'GVX25-TEST', 'S8 SIVACON', 'E. İldem', 0, 'not_started'],
    );
    assert.equal((await get('/orders/7024064430')).status, 200);
  });

  it('refuses a number that is already registered', async () => {
    const { status, body } = await post('/orders', order);
    assert.equal(status, 409);
    assert.deepEqual([body.error.code, body.field], ['ORDER_EXISTS', 'orderNo']);
  });

  it('checks the order number format and the required fields, saying which field', async () => {
    for (const orderNo of ['702406443', '8024064431', '7024-06443']) {
      const { status, body } = await post('/orders', { ...order, orderNo });
      assert.equal(status, 400);
      assert.deepEqual([body.error.code, body.field], ['INVALID_ORDER_NO', 'orderNo']);
    }
    const noCustomer = await post('/orders', { ...order, orderNo: '7024064431', customer: ' ' });
    assert.deepEqual([noCustomer.status, noCustomer.body.error.code, noCustomer.body.field], [400, 'FIELD_REQUIRED', 'customer']);
    const noType = await post('/orders', { ...order, orderNo: '7024064431', cubicleType: undefined });
    assert.deepEqual([noType.body.error.code, noType.body.field], ['FIELD_REQUIRED', 'cubicleType']);
    const tooLong = await post('/orders', { ...order, orderNo: '7024064431', controlledBy: 'x'.repeat(101) });
    assert.deepEqual([tooLong.body.error.code, tooLong.body.field], ['FIELD_TOO_LONG', 'controlledBy']);
    assert.equal((await get('/orders/7024064431')).status, 404);
  });
});

describe('POST /api/orders/:orderNo/panels', () => {
  it('adds a panel after the PL panels', async () => {
    const { status, body } = await post('/orders/7024000001/panels', { panelNo: ' 16 ' });
    assert.equal(status, 201);
    assert.deepEqual([body.panelNo, body.status, body.order.customer], ['16', 'not_started', 'DEMO-MSB01']);
    const panels = (await get('/orders/7024000001/panels')).body;
    assert.equal(panels.at(-1).panelNo, '16');
    assert.equal(panels.at(-1).position, 17);
  });

  it('refuses a panel number already in the order, but allows it in another order', async () => {
    const { status, body } = await post('/orders/7024000001/panels', { panelNo: '16' });
    assert.equal(status, 409);
    assert.deepEqual([body.error.code, body.field], ['PANEL_EXISTS', 'panelNo']);
    assert.equal((await post('/orders/7024000002/panels', { panelNo: '16' })).status, 201);
  });

  it('answers 404 for an unknown order and 400 without a panel number', async () => {
    const missing = await post('/orders/7024099999/panels', { panelNo: '1' });
    assert.deepEqual([missing.status, missing.body.error.code, missing.body.orderNo], [404, 'ORDER_NOT_FOUND', '7024099999']);
    const empty = await post('/orders/7024000001/panels', {});
    assert.deepEqual([empty.status, empty.body.error.code, empty.body.field], [400, 'FIELD_REQUIRED', 'panelNo']);
  });
});
