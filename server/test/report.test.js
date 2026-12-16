import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

// A separate database, so this file can run in parallel with the others.
process.env.DB_NAME = 'lv_panel_qc_report_test';
const { dataSource } = await import('../src/db/dataSource.js');
const { dropDatabase, ensureDatabase } = await import('../src/db/admin.js');
const { default: demoOrder } = await import('../src/db/seeds/demo.js');
const { seedOrder } = await import('../src/db/seeds/seedOrder.js');
const { buildReportModel } = await import('../src/report/reportModel.js');
const { BLOCK_ROWS, ROWS_PER_PAGE, paginate, panelBlock } = await import('../src/report/layout.js');
const { createApp } = await import('../src/app.js');
const { buildReportWorkbook } = await import('../src/report/xlsx.js');
const { default: ExcelJS } = await import('exceljs');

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
});

after(async () => {
  server?.close();
  if (dataSource.isInitialized) await dataSource.destroy();
  await dropDatabase(process.env.DB_NAME);
});

const byPanel = (model, panelNo) => model.panels.find((p) => p.panelNo === panelNo);
const designations = (devices) => devices.map((d) => d.designation);

describe('report model', () => {
  it('returns null for an unregistered order', async () => {
    assert.equal(await buildReportModel('7024999999'), null);
  });

  it('carries the PL header and the counts', async () => {
    const model = await buildReportModel(demoOrder.orderNo);
    assert.deepEqual(model.header, {
      orderNo: '7024000001',
      customer: 'DEMO-MSB01',
      cubicleType: 'S8 SIVACON',
      controlledBy: null,
    });
    assert.equal(model.summary.panelCount, 16);
    assert.equal(model.summary.deviceCount, 31);
    assert.equal(model.summary.pendingImageCount, 0);
  });

  it('finds no blank report field in a PL whose yellow labels were never photographed', async () => {
    // The PL prints tag and designation; the yellow label they come from is not a report field itself.
    const model = await buildReportModel(demoOrder.orderNo);
    assert.ok(model.panels.flatMap((p) => p.devices.circuit_breaker).every((b) => b.yellowLabel === null));
    assert.equal(model.summary.incompleteDeviceCount, 0);
    assert.deepEqual(model.missingFields, []);
  });

  it('lists every panel in PL order with its devices grouped by type, in PL row order', async () => {
    const model = await buildReportModel(demoOrder.orderNo);
    assert.deepEqual(
      model.panels.map((p) => p.panelNo),
      demoOrder.panels.map((p) => p.panelNo),
    );
    for (const expected of demoOrder.panels) {
      const panel = byPanel(model, expected.panelNo);
      for (const type of ['circuit_breaker', 'current_transformer', 'voltage_transformer', 'relay']) {
        assert.deepEqual(
          designations(panel.devices[type]),
          expected.devices.filter((d) => d.deviceType === type).map((d) => d.designation),
          `panel ${expected.panelNo}, ${type}`,
        );
      }
    }
  });

  it('gives a breaker every value of its PL rows', async () => {
    const panel = byPanel(await buildReportModel(demoOrder.orderNo), '1');
    const [breaker] = panel.devices.circuit_breaker;
    assert.equal(breaker.tag, 'QA1');
    assert.equal(breaker.designation, 'MCB01');
    assert.equal(breaker.ratedCurrent, '5000A');
    assert.match(breaker.idNo, /^OE\/\d{12}$/);
    assert.equal(breaker.idNo, breaker.mergeKey);
    assert.equal(breaker.productCode, '3WA1350-5FE61-8EA4');
    assert.equal(breaker.productOptions, 'Z C11 D80 F40 R30 R55');
    assert.deepEqual(designations(panel.devices.relay), ['XG101']);
    assert.ok(panel.devices.relay[0].serialNumber);
  });

  it('keeps the three current transformers of panel 11 in order, next to its breaker', async () => {
    const panel = byPanel(await buildReportModel(demoOrder.orderNo), '11');
    assert.deepEqual(designations(panel.devices.circuit_breaker), ['LBB01']);
    assert.deepEqual(designations(panel.devices.current_transformer), ['BC01', 'BC02', 'BC03']);
    assert.ok(panel.devices.current_transformer.every((ct) => ct.serialNumber === ct.mergeKey));
    assert.equal(panel.isEmpty, false);
  });

  it('marks only panel 3 as empty; panel 13 has current transformers and no breaker', async () => {
    const model = await buildReportModel(demoOrder.orderNo);
    assert.deepEqual(
      model.panels.filter((p) => p.isEmpty).map((p) => p.panelNo),
      ['3'],
    );
    const empty = byPanel(model, '3');
    assert.ok(Object.values(empty.devices).every((list) => list.length === 0));
    const panel13 = byPanel(model, '13');
    assert.equal(panel13.isEmpty, false);
    assert.deepEqual(panel13.devices.circuit_breaker, []);
    assert.deepEqual(designations(panel13.devices.current_transformer), ['BC01_T', 'BC03_T']);
  });

  it('reports blank report fields per panel and across the order, without leaving the device out', async () => {
    const [{ id }] = await dataSource.query(
      `SELECT d.id FROM devices d JOIN panels p ON p.id = d.panelId JOIN orders o ON o.id = p.orderId
       WHERE o.orderNo = @0 AND p.panelNo = '5' AND d.deviceType = 'circuit_breaker'`,
      [demoOrder.orderNo],
    );
    await dataSource.query(`DELETE FROM device_fields WHERE deviceId = @0 AND [key] = 'productCode'`, [id]);
    try {
      const model = await buildReportModel(demoOrder.orderNo);
      const panel = byPanel(model, '5');
      assert.equal(panel.devices.circuit_breaker.length, 1);
      assert.equal(panel.devices.circuit_breaker[0].productCode, undefined);
      assert.deepEqual(
        [panel.devices.circuit_breaker[0].complete, panel.devices.circuit_breaker[0].missingFields],
        [false, ['productCode']],
      );
      const missing = panel.missingFields.find((m) => m.deviceId === id);
      assert.ok(missing.fields.includes('productCode'));
      assert.equal(missing.designation, 'FCB02');
      assert.ok(model.missingFields.some((m) => m.deviceId === id && m.panelNo === '5'));
      assert.equal(model.summary.incompleteDeviceCount, model.missingFields.length);
    } finally {
      await dataSource.transaction((manager) => seedOrder(manager, demoOrder));
    }
  });
});

describe('report layout', () => {
  const ct = (designation, serialNumber) => ({ designation, serialNumber });
  const breaker = {
    tag: 'QA1',
    designation: 'LBB01',
    ratedCurrent: '5000A',
    idNo: 'OE/260603600069',
    productCode: '3WA1350-5FE61-1AA4',
    productOptions: 'Z B40 D80 F40 R30',
  };
  const panel = (panelNo, devices = {}, isEmpty = false) => ({ panelNo, isEmpty, devices });

  it('puts the breaker in its PL rows and the transformers one per row beside it', () => {
    const block = panelBlock(
      panel('11', {
        circuit_breaker: [breaker],
        current_transformer: [ct('BC01', '1'), ct('BC02', '2'), ct('BC03', '3')],
        relay: [{ designation: 'XG112', serialNumber: '0422500195' }],
      }),
    );
    assert.equal(block.title, 'PANEL NO:11');
    assert.equal(block.rows.length, BLOCK_ROWS);
    assert.deepEqual(
      block.rows.map((r) => r.mlfb),
      ['QA1', 'LBB01', '5000A', '', 'OE/260603600069', '3WA1350-5FE61-1AA4', 'Z B40 D80 F40 R30', ''],
    );
    assert.deepEqual(
      block.rows.map((r) => r.idNo),
      [false, false, false, false, true, false, false, false],
    );
    assert.deepEqual(
      block.rows.slice(0, 4).map((r) => [r.ctTag, r.ctSerial]),
      [['BC01', '1'], ['BC02', '2'], ['BC03', '3'], ['', '']],
    );
    assert.equal(block.rows[0].relay, 'XG112:0422500195');
  });

  it('fills the ID No cell green for 3WA breakers only, as the reference PL does', () => {
    const greenRows = (productCode) =>
      panelBlock(panel('1', { circuit_breaker: [{ ...breaker, productCode }] }))
        .rows.map((r, i) => (r.idNo ? i : null))
        .filter((i) => i !== null);
    assert.deepEqual(greenRows('3WA1350-5FE61-1AA4'), [4]);
    assert.deepEqual(greenRows('3VA2225-6HN32-0AA0'), []);
    assert.deepEqual(greenRows(undefined), []);
  });

  it('prints a panel name as it is and an empty panel as one notice', () => {
    assert.equal(panelBlock(panel('15.MA001')).title, '15.MA001');
    const empty = panelBlock(panel('3', {}, true));
    assert.equal(empty.empty, true);
    assert.equal(empty.rows.length, BLOCK_ROWS);
  });

  it('gives a panel without a breaker no green ID No cell', () => {
    const block = panelBlock(panel('13', { current_transformer: [ct('BC01_T', '1')] }));
    assert.ok(block.rows.every((r) => !r.idNo && r.mlfb === ''));
  });

  it('adds a block per extra breaker, and for more transformers than one block holds', () => {
    assert.equal(panelBlock(panel('1', { circuit_breaker: [breaker, breaker] })).rows.length, 2 * BLOCK_ROWS);
    const cts = Array.from({ length: BLOCK_ROWS + 1 }, (_, i) => ct(`BC${i}`, String(i)));
    const block = panelBlock(panel('1', { current_transformer: cts }));
    assert.equal(block.rows.length, 2 * BLOCK_ROWS);
    assert.equal(block.rows[BLOCK_ROWS].ctTag, `BC${BLOCK_ROWS}`);
  });

  it('puts 7 blocks on a page, never splits a block and tops pages up with blank blocks', () => {
    const blocks = Array.from({ length: 16 }, (_, i) => panelBlock(panel(String(i + 1))));
    const pages = paginate(blocks);
    assert.equal(pages.length, 3);
    for (const page of pages) assert.equal(page.reduce((sum, b) => sum + b.rows.length, 0), ROWS_PER_PAGE);
    assert.deepEqual(
      pages[2].map((b) => b.title),
      ['PANEL NO:15', 'PANEL NO:16', '', '', '', '', ''],
    );

    const double = panelBlock(panel('7', { circuit_breaker: [breaker, breaker] }));
    const [first, second] = paginate([...blocks.slice(0, 6), double]);
    assert.equal(first.at(-1).title, '');
    assert.equal(second[0], double);
  });
});

describe('GET /api/orders/:orderNo/report', () => {
  it('returns the report model as JSON by default', async () => {
    const res = await fetch(`${baseUrl}/orders/${demoOrder.orderNo}/report`);
    assert.equal(res.status, 200);
    const model = await res.json();
    assert.equal(model.header.orderNo, demoOrder.orderNo);
    assert.equal(model.panels.length, 16);
    assert.ok(Array.isArray(model.missingFields));
  });

  it('returns a three-page PDF with the incomplete and pending counts in its headers', async () => {
    const res = await fetch(`${baseUrl}/orders/${demoOrder.orderNo}/report?format=pdf`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.equal(res.headers.get('content-disposition'), `attachment; filename="${demoOrder.orderNo}_PL.pdf"`);
    const model = await buildReportModel(demoOrder.orderNo);
    assert.equal(res.headers.get('x-report-incomplete-devices'), String(model.summary.incompleteDeviceCount));
    assert.equal(res.headers.get('x-report-pending-images'), '0');
    const pdf = Buffer.from(await res.arrayBuffer()).toString('latin1');
    assert.ok(pdf.startsWith('%PDF-'));
    assert.equal(pdf.match(/\/Type \/Page\b/g).length, 3);
  });

  it('still produces the PDF when devices have blank report fields', async () => {
    await dataSource.query(
      `UPDATE d SET designation = NULL FROM devices d JOIN panels p ON p.id = d.panelId
       WHERE p.panelNo = '1' AND d.deviceType = 'circuit_breaker'`,
    );
    try {
      const res = await fetch(`${baseUrl}/orders/${demoOrder.orderNo}/report?format=pdf`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-report-incomplete-devices'), '1');
    } finally {
      await dataSource.transaction((manager) => seedOrder(manager, demoOrder));
    }
  });

  it('answers 404 for an unknown order and 400 for an unknown format', async () => {
    const missing = await fetch(`${baseUrl}/orders/7024999999/report?format=pdf`);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), {
      error: { code: 'ORDER_NOT_FOUND', message: 'Order 7024999999 is not registered.' },
      orderNo: '7024999999',
    });
    const docx = await fetch(`${baseUrl}/orders/${demoOrder.orderNo}/report?format=docx`);
    assert.equal(docx.status, 400);
    assert.equal((await docx.json()).error.code, 'INVALID_REPORT_FORMAT');
  });
});

describe('Excel primary list', () => {
  const HEADER_ROWS = 7;
  const panelsOf = async () => (await buildReportModel(demoOrder.orderNo)).panels;

  it('prints on US Letter portrait, one page wide, three pages with the header rows on each', async () => {
    const sheet = buildReportWorkbook(await buildReportModel(demoOrder.orderNo)).worksheets[0];
    const setup = sheet.pageSetup;
    assert.deepEqual(
      [setup.paperSize, setup.orientation, setup.fitToPage, setup.fitToWidth, setup.fitToHeight, setup.printTitlesRow],
      [1, 'portrait', true, 1, 0, '1:7'],
    );
    // 7 blocks of 8 rows a page; a break after the first two pages.
    assert.deepEqual(
      sheet.rowBreaks.map((b) => b.id),
      [HEADER_ROWS + 56, HEADER_ROWS + 112],
    );
    assert.equal(setup.printArea, `A1:H${HEADER_ROWS + 3 * 56}`);
  });

  it('carries the PL header and column headings', async () => {
    const sheet = buildReportWorkbook(await buildReportModel(demoOrder.orderNo)).worksheets[0];
    assert.deepEqual(
      [2, 3, 4, 5].map((r) => [sheet.getCell(r, 1).value, sheet.getCell(r, 4).value]),
      [
        ['Sip No / Order No:', '7024000001'],
        ['Müşteri / Customer :', 'DEMO-MSB01'],
        ['Pano Tipi / Cubicle Type:', 'S8 SIVACON'],
        ['Kontrol Eden / Controlled by:', ''],
      ],
    );
    assert.deepEqual(
      [1, 2, 4, 5, 7, 8].map((c) => sheet.getCell(HEADER_ROWS, c).value),
      ['Panel No', 'MLFB', 'Serial', 'CT\nL1-L2-L3', 'VT\nL1-L2-L3', 'Relay No/ Sayaç No'],
    );
  });

  it('writes every cell of every block as the layout places it, the same grid the PDF draws', async () => {
    const panels = await panelsOf();
    const sheet = buildReportWorkbook(await buildReportModel(demoOrder.orderNo)).worksheets[0];
    let row = HEADER_ROWS + 1;
    for (const blocks of paginate(panels.map(panelBlock))) {
      for (const block of blocks) {
        assert.equal(sheet.getCell(row, 1).value, block.title.replace(/^PANEL /, 'PANEL\n'));
        assert.equal(sheet.getCell(row + 7, 1).master.address, sheet.getCell(row, 1).address, 'title spans its block');
        if (!block.empty) {
          block.rows.forEach((cells, i) => {
            const values = [3, 4, 5, 6, 7, 8].map((c) => sheet.getCell(row + i, c).value);
            assert.deepEqual(values, [cells.mlfb, cells.ctTag, cells.ctSerial, cells.vtTag, cells.vtSerial, cells.relay]);
            const green = sheet.getCell(row + i, 3).fill?.fgColor?.argb === 'FF92D050';
            assert.equal(green, cells.idNo, `${block.title} row ${i}`);
          });
        }
        row += block.rows.length;
      }
    }
  });

  it('fills the ID No green for 3WA breakers only and writes an empty panel as one notice', async () => {
    const sheet = buildReportWorkbook(await buildReportModel(demoOrder.orderNo)).worksheets[0];
    const greens = [];
    sheet.eachRow((row) => {
      const cell = row.getCell(3);
      if (cell.fill?.fgColor?.argb === 'FF92D050') greens.push(cell.value);
    });
    const breakers = demoOrder.panels.flatMap((p) => p.devices.filter((d) => d.deviceType === 'circuit_breaker'));
    assert.deepEqual(greens, breakers.filter((b) => b.fields.productCode.startsWith('3WA')).map((b) => b.mergeKey));
    assert.ok(breakers.some((b) => b.fields.productCode.startsWith('3VA')));

    // Panel 3 is the third block: one notice across the device columns, spanning the block.
    const start = HEADER_ROWS + 1 + 2 * 8;
    assert.equal(sheet.getCell(start, 3).value, 'PRİMER LİSTEYE YAZILACAK CİHAZ YOKTUR.');
    assert.equal(sheet.getCell(start + 7, 8).master.address, sheet.getCell(start, 3).address);
  });

  it('draws block borders thick and the lines inside thin', async () => {
    const sheet = buildReportWorkbook(await buildReportModel(demoOrder.orderNo)).worksheets[0];
    const first = HEADER_ROWS + 1;
    assert.equal(sheet.getCell(first, 3).border.top.style, 'medium');
    assert.equal(sheet.getCell(first + 1, 3).border.top.style, 'thin');
    assert.equal(sheet.getCell(first + 7, 3).border.bottom.style, 'medium');
    assert.equal(sheet.getCell(first + 1, 1).border.left.style, 'medium');
    assert.equal(sheet.getCell(first + 1, 8).border.right.style, 'medium');
    assert.equal(sheet.getCell(first + 1, 4).border.left.style, 'thin');
  });

  it('answers format=xlsx with a workbook and the same warning headers as the PDF', async () => {
    const res = await fetch(`${baseUrl}/orders/${demoOrder.orderNo}/report?format=xlsx`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.equal(res.headers.get('content-disposition'), `attachment; filename="${demoOrder.orderNo}_PL.xlsx"`);
    assert.equal(res.headers.get('x-report-incomplete-devices'), '0');
    assert.equal(res.headers.get('x-report-pending-images'), '0');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await res.arrayBuffer()));
    const sheet = workbook.worksheets[0];
    assert.equal(sheet.name, `PL ${demoOrder.orderNo}`);
    assert.equal(sheet.getCell(2, 4).value, demoOrder.orderNo);
    assert.equal(sheet.pageSetup.printTitlesRow, '1:7');
  });
});
