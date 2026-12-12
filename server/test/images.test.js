import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { makeImage } from './fixtures.js';

// Testler ayrı bir veritabanında çalışır: her seferinde sıfırdan oluşturulup
// migration'lar uygulanır, sonunda silinir.
const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lv-qc-uploads-'));
process.env.UPLOAD_DIR = uploadDir;
process.env.MAX_UPLOAD_MB = '5';
process.env.QUALITY_MAX_INPUT_PIXELS = '2000000';
process.env.DB_NAME = 'lv_panel_qc_test';
const { createApp } = await import('../src/app.js');
const { dataSource } = await import('../src/db/dataSource.js');
const { dropDatabase, ensureDatabase } = await import('../src/db/admin.js');

const JPEG_HEADER_ONLY = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

let server;
let origin;
let baseUrl;

before(async () => {
  await dropDatabase(process.env.DB_NAME);
  await ensureDatabase(process.env.DB_NAME);
  await dataSource.initialize();
  await dataSource.runMigrations();

  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  origin = `http://localhost:${server.address().port}`;
  baseUrl = `${origin}/api`;
});

after(async () => {
  server?.close();
  if (dataSource.isInitialized) await dataSource.destroy();
  await dropDatabase(process.env.DB_NAME);
  await fs.rm(uploadDir, { recursive: true, force: true });
});

function upload({ bytes, name = 'foto.jpg', type = 'image/jpeg', deviceType = 'circuit_breaker', orderNo, panelNo }) {
  const form = new FormData();
  if (bytes) form.append('image', new Blob([bytes], { type }), name);
  if (deviceType) form.append('deviceType', deviceType);
  if (orderNo) form.append('orderNo', orderNo);
  if (panelNo) form.append('panelNo', panelNo);
  return fetch(`${baseUrl}/images`, { method: 'POST', body: form });
}

async function expectError(res, status, code) {
  assert.equal(res.status, status);
  assert.equal((await res.json()).error.code, code);
}

describe('POST /api/images', () => {
  it('uploads a JPEG, stores it as WebP and returns the record', async () => {
    const bytes = await makeImage.goodJpeg();
    const res = await upload({ bytes, name: 'kesici.jpeg', orderNo: '7024068125', panelNo: '10' });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.match(body.id, /^[0-9a-f-]{36}$/);
    assert.equal(body.deviceType, 'circuit_breaker');
    assert.equal(body.orderNo, '7024068125');
    assert.equal(body.panelNo, '10');
    assert.deepEqual(body.original, { name: 'kesici.jpeg', mimeType: 'image/jpeg', size: bytes.length });
    assert.equal(body.file.mimeType, 'image/webp');
    assert.equal(body.quality.width, 800);
    assert.ok(body.quality.brightness > 100 && body.quality.brightness < 160);
    assert.deepEqual(body.fields.map((f) => f.key), [
      'yellowLabel', 'tag', 'designation', 'idNo', 'ratedCurrent', 'productCode', 'productOptions',
    ]);

    const file = await fetch(`${origin}${body.file.url}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'image/webp');
    assert.equal((await sharp(Buffer.from(await file.arrayBuffer())).metadata()).format, 'webp');
  });

  it('accepts PNG', async () => {
    const res = await upload({ bytes: await makeImage.goodPng(), name: 'gt.PNG', type: 'image/png', deviceType: 'voltage_transformer' });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.original.mimeType, 'image/png');
    assert.equal(body.orderNo, null);
  });

  it('rejects an unsupported extension', async () => {
    const res = await upload({ bytes: await makeImage.goodJpeg(), name: 'foto.webp', type: 'image/webp' });
    await expectError(res, 415, 'UNSUPPORTED_FORMAT');
  });

  it('rejects a .jpg file whose content is not an image', async () => {
    await expectError(await upload({ bytes: Buffer.from('not an image') }), 415, 'UNSUPPORTED_FORMAT');
  });

  it('rejects a file with a valid signature but a corrupted body', async () => {
    await expectError(await upload({ bytes: JPEG_HEADER_ONLY }), 415, 'IMAGE_DECODE_FAILED');
  });

  it('rejects an invalid device type', async () => {
    const res = await upload({ bytes: await makeImage.goodJpeg(), deviceType: 'transformer' });
    await expectError(res, 400, 'INVALID_DEVICE_TYPE');
  });

  it('rejects a panel number without an order number', async () => {
    const res = await upload({ bytes: await makeImage.goodJpeg(), panelNo: '10' });
    await expectError(res, 400, 'ORDER_NO_REQUIRED');
  });

  it('returns 400 when no file is sent', async () => {
    await expectError(await upload({}), 400, 'FILE_REQUIRED');
  });

  it('rejects a file exceeding the size limit', async () => {
    const big = Buffer.concat([await makeImage.goodJpeg(), Buffer.alloc(5 * 1024 * 1024)]);
    await expectError(await upload({ bytes: big }), 413, 'FILE_TOO_LARGE');
  });
});

describe('Image quality check', () => {
  it('rejects a dark image', async () => {
    await expectError(await upload({ bytes: await makeImage.darkJpeg() }), 422, 'IMAGE_TOO_DARK');
  });

  it('rejects an overexposed image', async () => {
    await expectError(await upload({ bytes: await makeImage.brightJpeg() }), 422, 'IMAGE_TOO_BRIGHT');
  });

  it('rejects a blurry image', async () => {
    await expectError(await upload({ bytes: await makeImage.blurryJpeg() }), 422, 'IMAGE_TOO_BLURRY');
  });

  it('rejects a low-resolution image', async () => {
    await expectError(await upload({ bytes: await makeImage.smallJpeg() }), 422, 'IMAGE_RESOLUTION_TOO_LOW');
  });

  it('rejects an image exceeding the pixel limit without decoding it', async () => {
    await expectError(await upload({ bytes: await makeImage.goodJpeg(2000, 1500) }), 413, 'IMAGE_DIMENSIONS_TOO_LARGE');
  });

  it('does not write a rejected image to disk or the database', async () => {
    const filesBefore = await fs.readdir(uploadDir);
    const [{ count: rowsBefore }] = await dataSource.query('SELECT COUNT(*) AS count FROM images');
    await upload({ bytes: await makeImage.darkJpeg() });
    assert.deepEqual(await fs.readdir(uploadDir), filesBefore);
    const [{ count: rowsAfter }] = await dataSource.query('SELECT COUNT(*) AS count FROM images');
    assert.equal(rowsAfter, rowsBefore);
  });
});

describe('Database record', () => {
  it('record can be read back from the database', async () => {
    const created = await (await upload({ bytes: await makeImage.goodJpeg(), deviceType: 'current_transformer', orderNo: '7024000001', panelNo: '3' })).json();
    const res = await fetch(`${baseUrl}/images/${created.id}`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), created);
  });

  it('does not duplicate the same order and panel', async () => {
    for (let i = 0; i < 3; i++) {
      await upload({ bytes: await makeImage.goodJpeg(), orderNo: '7024000002', panelNo: '5' });
    }
    await upload({ bytes: await makeImage.goodJpeg(), orderNo: '7024000002', panelNo: '6' });

    const orders = await dataSource.query(`SELECT id FROM orders WHERE orderNo = '7024000002'`);
    assert.equal(orders.length, 1);
    const panels = await dataSource.query(`SELECT panelNo FROM panels WHERE orderId = ${orders[0].id} ORDER BY panelNo`);
    assert.deepEqual(panels.map((p) => p.panelNo), ['5', '6']);
    const [{ count }] = await dataSource.query(`SELECT COUNT(*) AS count FROM images WHERE orderId = ${orders[0].id}`);
    assert.equal(count, 4);
  });

  it('does not duplicate the order on concurrent uploads', async () => {
    const bytes = await makeImage.goodJpeg();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => upload({ bytes, orderNo: '7024000003', panelNo: '1' })),
    );
    assert.deepEqual(results.map((r) => r.status), [201, 201, 201, 201, 201]);
    const orders = await dataSource.query(`SELECT id FROM orders WHERE orderNo = '7024000003'`);
    assert.equal(orders.length, 1);
  });

  it('writes the device type fields to image_fields', async () => {
    const created = await (await upload({ bytes: await makeImage.goodJpeg(), deviceType: 'current_transformer' })).json();
    const rows = await dataSource.query('SELECT [key] FROM image_fields WHERE imageId = @0 ORDER BY id', [created.id]);
    assert.deepEqual(rows.map((r) => r.key), ['yellowLabel', 'designation', 'ratio', 'serialNumber']);
  });

  it('returns 404 for an unknown or invalid id', async () => {
    await expectError(await fetch(`${baseUrl}/images/00000000-0000-0000-0000-000000000000`), 404, 'NOT_FOUND');
    await expectError(await fetch(`${baseUrl}/images/abc`), 404, 'NOT_FOUND');
  });
});

describe('Original file and status', () => {
  it('keeps the original byte for byte next to the WebP copy, with its hash', async () => {
    const bytes = await makeImage.goodJpeg();
    const created = await (await upload({ bytes })).json();
    const [row] = await dataSource.query(
      'SELECT status, originalPath, sha256 FROM images WHERE id = @0', [created.id],
    );
    assert.equal(row.status, 'uploaded');
    assert.equal(row.originalPath, `originals/${created.id}.jpg`);
    assert.deepEqual(await fs.readFile(path.join(uploadDir, row.originalPath)), bytes);
    assert.equal(row.sha256, createHash('sha256').update(bytes).digest('hex'));
    // The path is internal (OCR input) and is not exposed by the API.
    assert.equal(JSON.stringify(created).includes('originals/'), false);
  });

  it('removes both files when the database write fails', async () => {
    const filesBefore = await listFiles();
    // orderNo is nvarchar(50): a longer value passes validation but fails in SQL Server.
    const res = await upload({ bytes: await makeImage.goodJpeg(), orderNo: '7'.repeat(60) });
    assert.equal(res.status, 500);
    assert.deepEqual(await listFiles(), filesBefore);
  });

  it('only accepts known statuses in the database', async () => {
    const created = await (await upload({ bytes: await makeImage.goodJpeg() })).json();
    for (const status of ['extracted', 'reviewed']) {
      await dataSource.query('UPDATE images SET status = @0 WHERE id = @1', [status, created.id]);
    }
    await assert.rejects(
      dataSource.query("UPDATE images SET status = 'done' WHERE id = @0", [created.id]),
      /CK_images_status/,
    );
  });
});

async function listFiles() {
  return (await fs.readdir(uploadDir, { recursive: true })).sort();
}

describe('GET /api/health', () => {
  it('reports the database connection', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.deepEqual(await res.json(), { status: 'ok', db: 'ok' });
  });
});

describe('GET /api/device-types', () => {
  it('lists the device types with their merge keys', async () => {
    const res = await fetch(`${baseUrl}/device-types`);
    const body = await res.json();
    assert.deepEqual(
      body.map((t) => [t.key, t.mergeKey]),
      [
        ['panel_label', null],
        ['circuit_breaker', 'idNo'],
        ['current_transformer', 'serialNumber'],
        ['voltage_transformer', 'serialNumber'],
        ['relay', 'serialNumber'],
      ],
    );
  });

  it('gives every device type its merge key as a field', async () => {
    const body = await (await fetch(`${baseUrl}/device-types`)).json();
    for (const type of body.filter((t) => t.mergeKey)) {
      assert.ok(type.fields.some((f) => f.key === type.mergeKey), type.key);
    }
  });
});
