import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import http from 'node:http';
import sharp from 'sharp';
import { makeImage } from './fixtures.js';

// Testler ayrı bir veritabanında çalışır: her seferinde sıfırdan oluşturulup
// migration'lar uygulanır, sonunda silinir.
const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lv-qc-uploads-'));
process.env.UPLOAD_DIR = uploadDir;
process.env.MAX_UPLOAD_MB = '5';
process.env.QUALITY_MAX_INPUT_PIXELS = '2000000';
process.env.DB_NAME = 'lv_panel_qc_test';

// Görsel model sahte bir HTTP sunucusudur. Varsayılan cevap 503: okuma başarısız olur, görsel
// "uploaded" kalır; okumayı sınayan testler cevabı kendisi belirler.
const failingModel = (req, res) => res.writeHead(503).end();
let modelCalls = 0;
let respondModel = failingModel;
const modelStub = http.createServer((req, res) => {
  modelCalls++;
  req.resume().on('end', () => respondModel(req, res));
});
await new Promise((resolve) => modelStub.listen(0, resolve));
process.env.GEMINI_BASE_URL = `http://localhost:${modelStub.address().port}/v1beta`;
process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_MODEL = 'test-model';

// OCR servisi de sahte bir HTTP sunucusudur. Varsayılan cevap 503: OCR başarısızken okuma testleri
// OCR'siz sonuçlarla birebir aynı kalmalıdır (OCR'nin yokluğu hiçbir zaman ceza değildir).
const failingOcr = (req, res) => res.writeHead(503).end();
let respondOcr = failingOcr;
const ocrStub = http.createServer((req, res) => req.resume().on('end', () => respondOcr(req, res)));
await new Promise((resolve) => ocrStub.listen(0, resolve));
process.env.OCR_URL = `http://localhost:${ocrStub.address().port}`;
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

  // Yükleme yalnızca kayıtlı sipariş/panoya yapılır.
  await register('7024068125', ['10']);
  await register('7024000001', ['3']);
  await register('7024000002', ['5', '6']);
});

async function register(orderNo, panelNos) {
  const post = (url, body) =>
    fetch(`${baseUrl}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post('/orders', { orderNo, customer: 'TEST', cubicleType: 'S8 SIVACON' })).status, 201);
  for (const panelNo of panelNos) assert.equal((await post(`/orders/${orderNo}/panels`, { panelNo })).status, 201);
}

after(async () => {
  server?.close();
  modelStub.close();
  ocrStub.close();
  if (dataSource.isInitialized) await dataSource.destroy();
  await dropDatabase(process.env.DB_NAME);
  await fs.rm(uploadDir, { recursive: true, force: true });
});

function upload({ bytes, name = 'foto.jpg', type = 'image/jpeg', deviceType = 'circuit_breaker', orderNo, panelNo, uploadBatch }) {
  const form = new FormData();
  if (uploadBatch) form.append('uploadBatch', uploadBatch);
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
    // extraction yalnızca yükleme cevabındadır: o anki okumanın sonucu, kaydın parçası değil.
    const { extraction, ...record } = created;
    assert.deepEqual(extraction, { status: 'not_supported' });
    assert.deepEqual(await res.json(), record);
  });

  it('attaches uploads to the registered order and panel', async () => {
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

  it('rejects an order that is not registered and creates nothing', async () => {
    const filesBefore = await listFiles();
    const res = await upload({ bytes: await makeImage.goodJpeg(), orderNo: '7024064492', panelNo: '1' });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, 'ORDER_NOT_FOUND');
    assert.equal(body.orderNo, '7024064492');
    assert.equal((await dataSource.query(`SELECT id FROM orders WHERE orderNo = '7024064492'`)).length, 0);
    assert.deepEqual(await listFiles(), filesBefore);
  });

  it('rejects a panel that is not registered in the order and creates nothing', async () => {
    const res = await upload({ bytes: await makeImage.goodJpeg(), orderNo: '7024000002', panelNo: '7' });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, 'PANEL_NOT_FOUND');
    assert.deepEqual([body.orderNo, body.panelNo], ['7024000002', '7']);
    const panels = await dataSource.query(
      `SELECT p.panelNo FROM panels p JOIN orders o ON o.id = p.orderId WHERE o.orderNo = '7024000002'`,
    );
    assert.deepEqual(panels.map((p) => p.panelNo).sort(), ['5', '6']);
  });

  it('rejects an order number that is not 7024 followed by 6 digits', async () => {
    for (const orderNo of ['702406442', '70240644290', '8024064429', '7024O64429']) {
      await expectError(await upload({ bytes: await makeImage.goodJpeg(), orderNo }), 400, 'INVALID_ORDER_NO');
    }
  });

  it('writes the device type fields to image_fields', async () => {
    const created = await (await upload({ bytes: await makeImage.goodJpeg(), deviceType: 'current_transformer' })).json();
    const rows = await dataSource.query('SELECT [key] FROM image_fields WHERE imageId = @0 ORDER BY id', [created.id]);
    assert.deepEqual(rows.map((r) => r.key), ['yellowLabel', 'designation', 'ratio', 'serialNumber']);
  });

  it('returns 404 for an unknown or invalid id', async () => {
    for (const id of ['00000000-0000-0000-0000-000000000000', 'abc']) {
      await expectError(await fetch(`${baseUrl}/images/${id}`), 404, 'IMAGE_NOT_FOUND');
      await expectError(await fetch(`${baseUrl}/images/${id}/file`), 404, 'IMAGE_NOT_FOUND');
    }
  });

  it('serves the stored file, and answers 404 in JSON when the file is gone from disk', async () => {
    const created = await (await upload({ bytes: await makeImage.goodJpeg() })).json();
    const served = await fetch(`${baseUrl}/images/${created.id}/file`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/webp');

    await fs.rm(path.join(uploadDir, `${created.id}.webp`));
    const res = await fetch(`${baseUrl}/images/${created.id}/file`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type'), /^application\/json/);
    assert.deepEqual(await res.json(), {
      error: { code: 'IMAGE_FILE_NOT_FOUND', message: 'The image file is missing.' },
      imageId: created.id,
    });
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
    // originalName is nvarchar(255): a longer file name passes validation but fails in SQL Server.
    const res = await upload({ bytes: await makeImage.goodJpeg(), name: `${'a'.repeat(300)}.jpg` });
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

describe('Field extraction', () => {
  const answer = (fields) => (req, res) =>
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(fields) }] } }] }));
  const read = (value, confidence = 0.95) => ({ value, confidence });
  const breakerAnswer = {
    yellowLabel: read('-QA1\n-LBB01'),
    idNo: read('OE/260603600069'),
    ratedCurrent: read('5000 A', 0.6),
    productCode: read(null, 0),
    productOptions: read('Z= D8O F40'),
  };
  const fieldOf = (body, key) => body.fields.find((f) => f.key === key);

  after(() => {
    respondModel = failingModel;
  });

  it('reads a breaker photo, derives tag and designation and scores every field', async () => {
    respondModel = answer(breakerAnswer);
    const res = await upload({ bytes: await makeImage.goodJpeg() });
    assert.equal(res.status, 201);
    const body = await res.json();

    assert.equal(body.status, 'extracted');
    assert.deepEqual(body.extraction, { status: 'extracted' });
    assert.deepEqual(
      body.fields.map(({ key, value, score }) => [key, value, score]),
      [
        ['yellowLabel', '-QA1 -LBB01', 85],
        ['tag', 'QA1', 85],
        ['designation', 'LBB01', 85],
        ['idNo', 'OE/260603600069', 85],
        ['ratedCurrent', '5000A', 60],
        ['productCode', null, 0],
        ['productOptions', 'Z D8O F40', 25],
      ],
    );
    assert.equal(fieldOf(body, 'productOptions').note, 'Format beklenen desene uymuyor: Z ve boşlukla ayrılmış kodlar (ör. Z D80 F40)');
    assert.equal(fieldOf(body, 'productCode').note, 'Fotoğrafta okunamadı — değeri elle gir');
  });

  it('keeps the model confidence on the server only', async () => {
    respondModel = answer(breakerAnswer);
    const body = await (await upload({ bytes: await makeImage.goodJpeg() })).json();
    assert.ok(body.fields.every((f) => !('confidence' in f)));
    const again = await (await fetch(`${baseUrl}/images/${body.id}`)).json();
    assert.ok(again.fields.every((f) => !('confidence' in f)));

    const [row] = await dataSource.query(
      "SELECT confidence, score FROM image_fields WHERE imageId = @0 AND [key] = 'ratedCurrent'",
      [body.id],
    );
    assert.deepEqual(row, { confidence: 0.6, score: 60 });
  });

  it('keeps the upload when the model fails and says why', async () => {
    respondModel = failingModel;
    const res = await upload({ bytes: await makeImage.goodJpeg() });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'uploaded');
    assert.equal(body.extraction.status, 'failed');
    assert.equal(body.extraction.error.code, 'VISION_REQUEST_FAILED');
    assert.ok(body.fields.every((f) => f.value === null && f.score === null));
  });

  it('does not call the model for device types without extraction', async () => {
    respondModel = answer({});
    const before = modelCalls;
    const body = await (await upload({ bytes: await makeImage.goodJpeg(), deviceType: 'current_transformer' })).json();
    assert.equal(modelCalls, before);
    assert.equal(body.status, 'uploaded');
    assert.deepEqual(body.extraction, { status: 'not_supported' });
  });

  describe('against the recorded order', () => {
    let panel11Breaker;

    before(async () => {
      const { default: demoOrder } = await import('../src/db/seeds/demo.js');
      const { seedOrder } = await import('../src/db/seeds/seedOrder.js');
      await dataSource.transaction((manager) => seedOrder(manager, demoOrder));
      panel11Breaker = demoOrder.panels.find((p) => p.panelNo === '11').devices[0];
    });

    it('adds the catalogue signal for values recorded for the panel', async () => {
      respondModel = answer({ ...breakerAnswer, idNo: read(panel11Breaker.fields.idNo), productCode: read('3WA1350-5FE61-1AA4') });
      const body = await (await upload({ bytes: await makeImage.goodJpeg(), orderNo: '7024000001', panelNo: '11' })).json();
      assert.equal(fieldOf(body, 'idNo').score, 100);
      assert.equal(fieldOf(body, 'designation').score, 100);
      assert.equal(fieldOf(body, 'productCode').score, 100);
      // Panel 11's breaker is QA1 / LBB01 in the PL, but its yellow label was never recorded.
      assert.equal(fieldOf(body, 'yellowLabel').score, 85);
    });

    it('returns both values when the panel label disagrees with the selected panel', async () => {
      respondModel = answer({
        orderNo: read('7024000001'),
        panelNo: read('10'),
        lot: read(null, 0),
        panoSira: read('002010'),
        typical: read('FCB1'),
      });
      const body = await (
        await upload({ bytes: await makeImage.goodJpeg(), deviceType: 'panel_label', orderNo: '7024000001', panelNo: '11' })
      ).json();
      assert.equal(body.status, 'extracted');
      assert.equal(body.panelNo, '11');
      assert.deepEqual(body.labelMismatches, [{ key: 'panelNo', read: '10', selected: '11' }]);
      // Panel 10 exists in the order: the read number is a known one.
      assert.equal(fieldOf(body, 'panelNo').score, 100);

      const again = await (await fetch(`${baseUrl}/images/${body.id}`)).json();
      assert.deepEqual(again.labelMismatches, body.labelMismatches);
    });

    it('reports no mismatch when the label matches', async () => {
      respondModel = answer({ orderNo: read('7024000001'), panelNo: read('11'), lot: read(null, 0), panoSira: read(null, 0), typical: read(null, 0) });
      const body = await (
        await upload({ bytes: await makeImage.goodJpeg(), deviceType: 'panel_label', orderNo: '7024000001', panelNo: '11' })
      ).json();
      assert.deepEqual(body.labelMismatches, []);
    });
  });
});

describe('Second reader (OCR)', () => {
  const answer = (fields) => (req, res) =>
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(fields) }] } }] }));
  const ocrLines = (...texts) => (req, res) =>
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ lines: texts.map((text) => ({ text, confidence: 0.99, box: [0, 0, 1, 1] })), elapsedMs: 1 }));
  const read = (value, confidence = 0.95) => ({ value, confidence });
  const vision = {
    yellowLabel: read('-QA1 -LBB01'),
    idNo: read('OE/260603600069'),
    ratedCurrent: read('5000A', 0.6),
    productCode: read(null, 0),
    productOptions: read(null, 0),
  };
  const fieldOf = (body, key) => body.fields.find((f) => f.key === key);
  const ocrValueOf = async (id, key) =>
    (await dataSource.query('SELECT ocrValue FROM image_fields WHERE imageId = @0 AND [key] = @1', [id, key]))[0].ocrValue;

  after(() => {
    respondModel = failingModel;
    respondOcr = failingOcr;
  });

  it('adds 30 where OCR read the same value, whatever its spacing, and keeps what it read', async () => {
    respondModel = answer(vision);
    respondOcr = ocrLines('ID-No.', 'OE/ 260603600069', 'In max 5000 A', '-QA1', '-LBB01');
    const body = await (await upload({ bytes: await makeImage.goodJpeg() })).json();
    assert.equal(fieldOf(body, 'idNo').score, 100);
    assert.deepEqual([fieldOf(body, 'ratedCurrent').score, fieldOf(body, 'ratedCurrent').note], [90, null]);
    // The yellow label is measured but gives no signal: partial reads would look like agreement.
    assert.equal(fieldOf(body, 'yellowLabel').score, 85);
    assert.equal(await ocrValueOf(body.id, 'idNo'), 'OE/260603600069');
    assert.equal(await ocrValueOf(body.id, 'yellowLabel'), null);
    assert.ok(body.fields.every((f) => !('ocrValue' in f)));
  });

  it('reads again with the line orientation classifier only when the first read found no field value', async () => {
    const urls = [];
    const upsideDown = ocrLines('oN-QI', '69000630S062/ ƎO');
    const upright = ocrLines('ID-No.', 'OE/ 260603600069');
    respondModel = answer(vision);
    respondOcr = (req, res) => {
      urls.push(req.url);
      (req.url.includes('textline_orientation=true') ? upright : upsideDown)(req, res);
    };
    const body = await (await upload({ bytes: await makeImage.goodJpeg() })).json();
    assert.deepEqual(urls, ['/ocr', '/ocr?textline_orientation=true']);
    assert.equal(fieldOf(body, 'idNo').score, 100);

    urls.length = 0;
    respondOcr = (req, res) => {
      urls.push(req.url);
      upright(req, res);
    };
    await upload({ bytes: await makeImage.goodJpeg() });
    assert.deepEqual(urls, ['/ocr']);
  });

  it('caps at 45 where OCR read a different pattern-valid value', async () => {
    respondModel = answer(vision);
    respondOcr = ocrLines('OE/260603600060', '1000A');
    const body = await (await upload({ bytes: await makeImage.goodJpeg() })).json();
    assert.deepEqual(
      [fieldOf(body, 'idNo').score, fieldOf(body, 'idNo').note],
      [45, 'OCR farklı okudu: OE/260603600069 / OE/260603600060'],
    );
    assert.equal(fieldOf(body, 'ratedCurrent').note, 'OCR farklı okudu: 5000A / 1000A');
  });

  it('fills a suggestion from OCR when the vision model fails, and still says why', async () => {
    respondModel = failingModel;
    respondOcr = ocrLines('3WA1110-3AE02-0AA0', 'Z=D80 F40', 'OE/260000000143');
    const res = await upload({ bytes: await makeImage.goodJpeg() });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'extracted');
    assert.deepEqual([body.extraction.status, body.extraction.error.code], ['extracted', 'VISION_REQUEST_FAILED']);
    assert.deepEqual(
      [fieldOf(body, 'idNo').value, fieldOf(body, 'idNo').score, fieldOf(body, 'idNo').note],
      ['OE/260000000143', 40, 'Yalnızca OCR okudu — doğrula'],
    );
    assert.equal(fieldOf(body, 'productCode').value, '3WA1110-3AE02-0AA0');
    assert.deepEqual([fieldOf(body, 'yellowLabel').value, fieldOf(body, 'productOptions').value], [null, null]);
  });

  it('keeps the upload and the old failure when both readers fail', async () => {
    respondModel = failingModel;
    respondOcr = failingOcr;
    const body = await (await upload({ bytes: await makeImage.goodJpeg() })).json();
    assert.deepEqual([body.status, body.extraction.status, body.extraction.error.code], ['uploaded', 'failed', 'VISION_REQUEST_FAILED']);
  });
});

describe('Upload batch: one ID No read in the batch stands in for the photos without one', () => {
  const answer = (fields) => (req, res) =>
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(fields) }] } }] }));
  const read = (value) => ({ value, confidence: 0.95 });
  const nothing = { yellowLabel: read(null), idNo: read(null), ratedCurrent: read(null), productCode: read(null), productOptions: read(null) };
  const front = { ...nothing, yellowLabel: read('-QA4 -LBB04') };
  const side = (id) => ({ ...nothing, idNo: read(id), productCode: read('3WA1110-3AE02-0AA0') });
  const plate = { ...nothing, ratedCurrent: read('1000A'), idNo: read('OE/260921') };
  const target = { orderNo: '7024068125', panelNo: '10' };

  // Each photo of the batch gets the next answer, in upload order.
  async function uploadBatch(answers, uploadBatch = randomUUID()) {
    const images = [];
    for (const fields of answers) {
      respondModel = answer(fields);
      const res = await upload({ bytes: await makeImage.goodJpeg(), ...target, uploadBatch });
      assert.equal(res.status, 201);
      images.push(await res.json());
    }
    respondModel = failingModel;
    return Promise.all(images.map(async (i) => (await fetch(`${baseUrl}/images/${i.id}`)).json()));
  }
  const idNoOf = (image) => image.fields.find((f) => f.key === 'idNo');

  // The acceptance case of the "Birleşik cihaz" view, end to end: the real API records go through the web's
  // group logic (web/src/lib/deviceGroup.js, the code the workspace runs) and its approval goes back to the API.
  it('turns the front, back and side of one breaker into one device approved once', async () => {
    const { findGroup, groupApproval, mergeGroupFields } = await import('../../web/src/lib/deviceGroup.js');
    const ID = 'OE/260000000811';
    const images = await uploadBatch([
      { ...nothing, yellowLabel: read('-QA1 -LBB11'), ratedCurrent: read('5000A') },
      { ...nothing, idNo: read(ID) },
      { ...nothing, productCode: read('3WA1350-5FE61-1AA4'), productOptions: read('Z B40 D80 F40') },
    ]);
    const [front, back, side] = images;
    const pendingBefore = (await (await fetch(`${baseUrl}/images/pending/count`)).json()).count;

    // The workspace's rows, newest first as in its grid.
    const rows = [...images].reverse().map((image) => ({ key: image.id, status: 'uploaded', uploadBatch: image.uploadBatch, image }));
    const breaker = (await (await fetch(`${baseUrl}/device-types`)).json()).find((t) => t.key === 'circuit_breaker');
    const group = findGroup(rows, back.id, breaker);
    assert.deepEqual(group.members.map((m) => [m.row.key, m.label]), [[front.id, '1/3'], [back.id, '2/3'], [side.id, '3/3']]);

    // One device on the right: the yellow label from one photo, the ID No from another, the MLFB from the third.
    const merged = Object.fromEntries(mergeGroupFields(group, breaker).map((m) => [m.key, m]));
    assert.deepEqual([merged.yellowLabel.value, merged.yellowLabel.source.label], ['-QA1 -LBB11', '1/3']);
    assert.deepEqual([merged.idNo.value, merged.idNo.source.label], [ID, '2/3']);
    assert.deepEqual([merged.productCode.value, merged.productCode.source.label], ['3WA1350-5FE61-1AA4', '3/3']);
    assert.ok(Object.values(merged).every((m) => !m.conflict));

    // Approved once.
    const { fields, sources, unresolved } = groupApproval(Object.values(merged), {});
    assert.deepEqual(unresolved, []);
    const res = await fetch(`${baseUrl}/devices/commit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageIds: group.members.map((m) => m.row.image.id), sources, deviceType: 'circuit_breaker', fields }),
    });
    assert.equal(res.status, 200);
    const { device, created } = await res.json();
    assert.equal(created, true);
    const [{ n }] = await dataSource.query('SELECT COUNT(*) AS n FROM devices WHERE mergeKey = @0', [ID]);
    assert.equal(n, 1);
    const sourceOf = (key) => device.fields.find((f) => f.key === key)?.sourceImageId;
    assert.deepEqual([sourceOf('idNo'), sourceOf('productCode'), sourceOf('ratedCurrent')], [back.id, side.id, front.id]);
    assert.deepEqual([device.yellowLabel, device.tag, device.designation], ['-QA1 -LBB11', 'QA1', 'LBB11']);

    // All three photos off the queue.
    for (const image of images) {
      const stored = await (await fetch(`${baseUrl}/images/${image.id}`)).json();
      assert.deepEqual([stored.status, stored.deviceId], ['reviewed', device.id]);
    }
    assert.equal((await (await fetch(`${baseUrl}/images/pending/count`)).json()).count, pendingBefore - 3);
  });

  it('suggests the one ID No to the other photos at score 30, and one device results on approval', async () => {
    const ID = 'OE/260000000801';
    // The ID No is read on the second photo: the first one, read earlier, is updated afterwards.
    const images = await uploadBatch([front, side(ID), plate]);
    for (const image of [images[0], images[2]]) {
      assert.deepEqual(
        [idNoOf(image).value, idNoOf(image).score, idNoOf(image).note, idNoOf(image).inferred],
        [ID, 30, 'Toplu yüklemeden çıkarıldı — doğrula', true],
      );
      assert.equal(image.status, 'extracted');
    }
    assert.deepEqual([idNoOf(images[1]).value, idNoOf(images[1]).inferred], [ID, false]);

    // The operator approves each photo as shown.
    let device;
    for (const image of images) {
      const fields = Object.fromEntries(image.fields.filter((f) => f.value != null).map((f) => [f.key, f.value]));
      const res = await fetch(`${baseUrl}/devices/commit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ imageId: image.id, deviceType: 'circuit_breaker', fields }),
      });
      assert.equal(res.status, 200);
      device = (await res.json()).device;
    }
    const [{ n }] = await dataSource.query('SELECT COUNT(*) AS n FROM devices WHERE mergeKey = @0', [ID]);
    assert.equal(n, 1);
    assert.equal(device.yellowLabel, '-QA4 -LBB04');
    assert.deepEqual([device.complete, device.missingFields], [true, []]);
  });

  it('makes no guess with two different ID Nos and takes back an earlier suggestion', async () => {
    const images = await uploadBatch([side('OE/260000000802'), front, side('OE/260000000803')]);
    assert.deepEqual(
      [idNoOf(images[1]).value, idNoOf(images[1]).inferred, idNoOf(images[1]).note],
      [null, false, 'Birlikte yüklenenlerde birden fazla ID No okundu — cihazı seç'],
    );
  });

  it('leaves a batch without any ID No alone, and refuses a malformed batch id', async () => {
    const images = await uploadBatch([front, front]);
    assert.ok(images.every((i) => idNoOf(i).value === null && !idNoOf(i).inferred));

    const res = await upload({ bytes: await makeImage.goodJpeg(), ...target, uploadBatch: 'not-a-uuid' });
    await expectError(res, 400, 'INVALID_UPLOAD_BATCH');
  });
});
