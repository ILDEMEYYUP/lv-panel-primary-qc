import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

// A separate database, so this file can run in parallel with the others.
process.env.DB_NAME = 'lv_panel_qc_device_search_test';
const { createApp } = await import('../src/app.js');
const { dataSource } = await import('../src/db/dataSource.js');
const { dropDatabase, ensureDatabase } = await import('../src/db/admin.js');
const { default: demoOrder } = await import('../src/db/seeds/demo.js');
const { breaker, currentTransformer } = await import('../src/db/seeds/devices.js');
const { seedOrder } = await import('../src/db/seeds/seedOrder.js');

// A second order with a BC01 of its own, to tell the order and panel filters apart.
const otherOrder = {
  orderNo: '7024000009',
  customer: 'OTHER',
  cubicleType: 'S8 SIVACON',
  controlledBy: null,
  panels: [
    {
      panelNo: '11',
      devices: [
        breaker({ designation: 'MCB09', ratedCurrent: '1000A', idNo: 'OE/269999000001', productCode: '3WA1110-4AE02-0AA0' }),
        currentTransformer('BC01', '29999001'),
      ],
    },
  ],
};

const demoDevices = demoOrder.panels.flatMap((panel) => panel.devices.map((device) => ({ ...device, panelNo: panel.panelNo })));

let server;
let baseUrl;

before(async () => {
  await dropDatabase(process.env.DB_NAME);
  await ensureDatabase(process.env.DB_NAME);
  await dataSource.initialize();
  await dataSource.runMigrations();
  await dataSource.transaction((manager) => seedOrder(manager, demoOrder));
  await dataSource.transaction((manager) => seedOrder(manager, otherOrder));
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  server?.close();
  if (dataSource.isInitialized) await dataSource.destroy();
  await dropDatabase(process.env.DB_NAME);
});

async function search(query) {
  const res = await fetch(`${baseUrl}/devices?${new URLSearchParams(query)}`);
  return { status: res.status, body: await res.json() };
}

const where = (items) => items.map((d) => `${d.orderNo}/${d.panelNo}/${d.designation}`).sort();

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

describe('GET /api/devices', () => {
  it('finds a breaker by a part of its ID No, with its order and panel', async () => {
    const target = demoDevices.find((d) => d.panelNo === '11' && d.deviceType === 'circuit_breaker');
    const part = target.mergeKey.slice(4, 14); // "OE/2" and the last digit left out
    const { status, body } = await search({ q: part });
    assert.equal(status, 200);
    const found = body.items.find((d) => d.mergeKey === target.mergeKey);
    assert.ok(found, `${part} should find ${target.mergeKey}`);
    assert.deepEqual(
      [found.deviceType, found.orderNo, found.panelNo, found.designation],
      ['circuit_breaker', '7024000001', '11', 'LBB01'],
    );
    assert.equal(found.complete, true);
    assert.deepEqual(found.missingFields, []);
    assert.ok(body.items.every((d) => d.mergeKey.includes(part) || d.designation?.includes(part)));
  });

  it('finds a serial number and a designation by a part of them', async () => {
    const ct = demoDevices.find((d) => d.panelNo === '2' && d.deviceType === 'current_transformer');
    // The demo's serials (26000004) and ID Nos (OE/260000000004) share digits; one digit left out keeps it unique.
    assert.deepEqual(where((await search({ q: ct.mergeKey.slice(1) })).body.items), ['7024000001/2/BC02']);

    assert.deepEqual(where((await search({ q: 'bc01' })).body.items), [
      '7024000001/11/BC01',
      '7024000001/13/BC01_T',
      '7024000001/4/BC01',
      '7024000009/11/BC01',
    ]);
  });

  it('filters by device type, order and panel', async () => {
    const cts = (await search({ type: 'current_transformer' })).body.items;
    assert.equal(cts.length, demoDevices.filter((d) => d.deviceType === 'current_transformer').length + 1);
    assert.ok(cts.every((d) => d.deviceType === 'current_transformer'));

    assert.deepEqual((await search({ q: 'BC0', type: 'relay' })).body.items, []);
    assert.deepEqual(where((await search({ q: 'BC01', orderNo: '7024000009' })).body.items), ['7024000009/11/BC01']);
    assert.deepEqual(where((await search({ q: 'BC01', panelNo: '11' })).body.items), [
      '7024000001/11/BC01',
      '7024000009/11/BC01',
    ]);
    assert.deepEqual(where((await search({ orderNo: '7024000001', panelNo: '1' })).body.items), [
      '7024000001/1/MCB01',
      '7024000001/1/XG101',
    ]);
  });

  it('lists the newest order first, then panels in PL order', async () => {
    const { items } = (await search({ q: 'BC01' })).body;
    assert.deepEqual(
      items.map((d) => `${d.orderNo}/${d.panelNo}`),
      ['7024000009/11', '7024000001/4', '7024000001/11', '7024000001/13'],
    );
  });

  it('stops at the limit and says there are more', async () => {
    const { body } = await search({ type: 'circuit_breaker', limit: '2' });
    assert.equal(body.items.length, 2);
    assert.equal(body.hasMore, true);
    const all = (await search({ type: 'circuit_breaker', limit: '200' })).body;
    assert.equal(all.hasMore, false);
  });

  it('reads the results in three queries, however many there are', async () => {
    // Ids, the devices with their fields, and their photos' readings (the score of each value).
    assert.equal(await countQueries(() => search({ type: 'current_transformer' })), 3);
  });

  it('treats %, _ and [ in the search term as letters', async () => {
    assert.deepEqual((await search({ q: '%' })).body.items, []);
    assert.deepEqual((await search({ q: 'C_1' })).body.items, []);
    assert.deepEqual(where((await search({ q: '01_T' })).body.items), ['7024000001/13/BC01_T']);
    assert.deepEqual((await search({ q: '[B]C' })).body.items, []);
  });

  it('refuses an unknown type, the panel label, a malformed order number and a bad limit', async () => {
    for (const [query, code] of [
      [{ type: 'transformer' }, 'INVALID_DEVICE_TYPE'],
      [{ type: 'panel_label' }, 'INVALID_DEVICE_TYPE'],
      [{ orderNo: '123' }, 'INVALID_ORDER_NO'],
      [{ limit: '0' }, 'INVALID_LIMIT'],
      [{ limit: '201' }, 'INVALID_LIMIT'],
    ]) {
      const { status, body } = await search(query);
      assert.equal(status, 400, JSON.stringify(query));
      assert.equal(body.error.code, code);
    }
    const repeated = await fetch(`${baseUrl}/devices?q=a&q=b`);
    assert.equal(repeated.status, 400);
  });
});
