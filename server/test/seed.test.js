import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

// images.test.js ile paralel çalışabilmesi için ayrı bir test veritabanı kullanılır.
process.env.DB_NAME = 'lv_panel_qc_seed_test';
const { dataSource } = await import('../src/db/dataSource.js');
const { dropDatabase, ensureDatabase } = await import('../src/db/admin.js');
const { Panel } = await import('../src/db/entities/Panel.js');
// Gerçek sipariş dosyası git'e girmez; testler aynı yapıdaki demo siparişle çalışır.
const { default: demoOrder } = await import('../src/db/seeds/demo.js');
const { seedOrder } = await import('../src/db/seeds/seedOrder.js');

before(async () => {
  await dropDatabase(process.env.DB_NAME);
  await ensureDatabase(process.env.DB_NAME);
  await dataSource.initialize();
  await dataSource.runMigrations();
});

after(async () => {
  if (dataSource.isInitialized) await dataSource.destroy();
  await dropDatabase(process.env.DB_NAME);
});

const seed = () => dataSource.transaction((manager) => seedOrder(manager, demoOrder));

async function countRows() {
  const [row] = await dataSource.query(`
    SELECT (SELECT COUNT(*) FROM orders) orders, (SELECT COUNT(*) FROM panels) panels,
           (SELECT COUNT(*) FROM devices) devices, (SELECT COUNT(*) FROM device_fields) fields`);
  return row;
}

describe('seed: demo order', () => {
  it('writes every panel and device of the PL', async () => {
    const result = await seed();
    assert.equal(result.panels, 16);
    assert.equal(result.devices, 31);

    const byType = await dataSource.query(
      'SELECT deviceType, COUNT(*) n FROM devices GROUP BY deviceType ORDER BY deviceType',
    );
    assert.deepEqual(
      Object.fromEntries(byType.map((r) => [r.deviceType, r.n])),
      { circuit_breaker: 14, current_transformer: 10, relay: 6, voltage_transformer: 1 },
    );
  });

  it('is idempotent: a second run updates instead of duplicating', async () => {
    const before = await countRows();
    await seed();
    assert.deepEqual(await countRows(), before);
  });

  it('keeps panel order and marks only panel 3 as empty, as booleans', async () => {
    const panels = await dataSource.getRepository(Panel).find({ order: { position: 'ASC' } });
    assert.deepEqual(
      panels.map((p) => p.panelNo),
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15.MA001', '15.PA001'],
    );
    assert.deepEqual(panels.filter((p) => p.isEmpty).map((p) => p.panelNo), ['3']);
    assert.ok(panels.every((p) => typeof p.isEmpty === 'boolean'));
  });

  it('stores tag, designation and yellowLabel on the device, the rest as fields', async () => {
    const [breaker] = await dataSource.query(`
      SELECT d.id, d.tag, d.designation, d.yellowLabel FROM devices d JOIN panels p ON p.id = d.panelId
      WHERE p.panelNo = '11' AND d.deviceType = 'circuit_breaker'`);
    assert.deepEqual({ ...breaker, id: undefined }, { id: undefined, tag: 'QA1', designation: 'LBB01', yellowLabel: null });

    const fields = await dataSource.query('SELECT [key], value FROM device_fields WHERE deviceId = @0', [breaker.id]);
    assert.deepEqual(Object.fromEntries(fields.map((r) => [r.key, r.value])), {
      idNo: 'OE/260000000010',
      ratedCurrent: '5000A',
      productCode: '3WA1350-5FE61-1AA4',
      productOptions: 'Z B40 D80 F40 R30',
    });

    const [vt] = await dataSource.query(
      "SELECT tag, designation, yellowLabel FROM devices WHERE deviceType = 'voltage_transformer'",
    );
    assert.deepEqual({ ...vt }, { tag: null, designation: 'TB244', yellowLabel: '-TB244' });
  });

  it('allows the same merge key for different device types only', async () => {
    const [panel] = await dataSource.query("SELECT TOP 1 id FROM panels WHERE panelNo = '5'");
    const insert = (deviceType) => dataSource.query(
      "INSERT INTO devices (panelId, deviceType, mergeKey) VALUES (@0, @1, 'SAME-123')", [panel.id, deviceType],
    );
    await insert('current_transformer');
    await insert('relay');
    await assert.rejects(insert('relay'), /UQ_devices_type_mergeKey/);
    await dataSource.query("DELETE FROM devices WHERE mergeKey = 'SAME-123'");
  });

  it('gives every device a distinct merge key from the demo sequences', async () => {
    const [row] = await dataSource.query('SELECT COUNT(DISTINCT mergeKey) n, COUNT(*) total FROM devices');
    assert.equal(row.n, row.total);
  });
});
