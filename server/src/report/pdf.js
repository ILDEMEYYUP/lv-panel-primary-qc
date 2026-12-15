import { createRequire } from 'node:module';
import path from 'node:path';
import pdfmake from 'pdfmake';
import { EMPTY_PANEL_TEXT, SECTION_LABELS, SECTION_ROWS, paginate, panelBlock } from './layout.js';

// The primary list (PL) as a PDF, reproducing reference/7024064429_PL.pdf: US Letter, the same column
// widths, row heights, line weights and font sizes (measured from the reference, in points).
// The PL uses Arial; Roboto (shipped with pdfmake) is embedded instead. The PDF standard fonts cannot
// print ğ ş ı İ, which the PL needs ("PRİMER LİSTEYE YAZILACAK CİHAZ YOKTUR.").
const require = createRequire(import.meta.url);
const fontDir = path.join(path.dirname(require.resolve('pdfmake/package.json')), 'fonts', 'Roboto');
pdfmake.setFonts({
  Roboto: {
    normal: path.join(fontDir, 'Roboto-Regular.ttf'),
    bold: path.join(fontDir, 'Roboto-Medium.ttf'),
    italics: path.join(fontDir, 'Roboto-Italic.ttf'),
    bolditalics: path.join(fontDir, 'Roboto-MediumItalic.ttf'),
  },
});
// The document definition is built here, never from user input, but nothing else should be readable.
pdfmake.setLocalAccessPolicy((file) => path.resolve(file).startsWith(fontDir + path.sep));
pdfmake.setUrlAccessPolicy(() => false);

const PAGE_MARGINS = [52.8, 25.3, 69.5, 20];
// Panel No · section label · MLFB · CT tag ("Serial") · CT · VT tag · VT · Relay No / Sayaç No
const COLUMN_WIDTHS = [51.2, 26.1, 113.3, 27.6, 74.9, 25.0, 80.0, 90.4];
const PADDING_X = 1;
// Row pitch from line to line, as measured; pdfmake adds the line above a row to its height.
const HEIGHTS = { band: 27, info: 9.7, spacer: 9.7, columnHeader: 21.3, row: 9.25 };
const LINE = { thick: 1.2, thin: 0.6 };
const FONT = { data: 5.8, label: 6.4, info: 7.1, title: 9, section: 7.7 };
const LINE_HEIGHT = 1.17; // Roboto's line height as a multiple of its size
const ID_NO_FILL = '#92D050';

export function renderReportPdf(model) {
  const pages = paginate(model.panels.map(panelBlock));
  const doc = {
    pageSize: 'LETTER',
    pageMargins: PAGE_MARGINS,
    defaultStyle: { font: 'Roboto', bold: true, fontSize: FONT.data, alignment: 'center' },
    info: { title: `Primer liste ${model.header.orderNo}`, subject: 'Primer liste' },
    content: pages.map((blocks, index) => ({
      ...pageTable(model.header, blocks, index + 1, pages.length),
      ...(index > 0 ? { pageBreak: 'before' } : {}),
    })),
  };
  return pdfmake.createPdf(doc).getBuffer();
}

// One page is one table: header rows, then its panel blocks.
function pageTable(header, blocks, pageNo, pageCount) {
  const body = [];
  const heights = [];
  // Lines drawn thick: the outer frame and the line under every header part and every panel block.
  const thickLines = new Set([0]);

  const lineWidth = (i) => (thickLines.has(i) ? LINE.thick : LINE.thin);

  let row = writeHeader(body, heights, header, pageNo, pageCount);
  for (const line of [1, 5, 6, row]) thickLines.add(line);
  for (const block of blocks) {
    row = writePanelBlock(body, heights, row, block);
    thickLines.add(row);
  }

  return {
    table: {
      widths: COLUMN_WIDTHS.map((w) => w - 2 * PADDING_X - LINE.thin),
      heights: (i) => heights[i] - lineWidth(i),
      body,
    },
    layout: {
      hLineWidth: lineWidth,
      vLineWidth: (i, node) => (i === 0 || i === node.table.widths.length ? LINE.thick : LINE.thin),
      paddingLeft: () => PADDING_X,
      paddingRight: () => PADDING_X,
      paddingTop: () => 0,
      paddingBottom: () => 0,
    },
  };
}

// The PL header: a blank band, the order block with the page number, a spacer and the column headings.
// Returns the next row.
function writeHeader(body, heights, header, pageNo, pageCount) {
  const span = (n) => Array.from({ length: n - 1 }, () => ({}));
  body.push([{ text: '', colSpan: 8 }, ...span(8)]);
  heights.push(HEIGHTS.band);

  const lines = [
    ['Sip No / Order No:', header.orderNo],
    ['Müşteri / Customer :', header.customer],
    ['Pano Tipi / Cubicle Type:', header.cubicleType],
    ['Kontrol Eden / Controlled by:', header.controlledBy],
  ];
  lines.forEach(([label, value], i) => {
    const last = i === lines.length - 1;
    body.push([
      {
        text: label,
        colSpan: 3,
        fontSize: FONT.label,
        alignment: 'left',
        border: [true, i === 0, false, last],
        margin: textMargin(HEIGHTS.info, FONT.label),
      },
      ...span(3),
      {
        text: value ?? '',
        colSpan: 4,
        bold: false,
        fontSize: FONT.info,
        margin: textMargin(HEIGHTS.info, FONT.info),
      },
      ...span(4),
      i === 0
        ? {
            text: `Page:     ${pageNo} /${pageCount}`,
            rowSpan: lines.length,
            bold: false,
            fontSize: FONT.info,
            margin: [0, 1.5, 0, 0],
          }
        : {},
    ]);
    heights.push(HEIGHTS.info);
  });

  body.push([{ text: '', colSpan: 8 }, ...span(8)]);
  heights.push(HEIGHTS.spacer);

  const heading = (text, extra = {}) => ({
    text,
    fontSize: FONT.label,
    margin: textMargin(HEIGHTS.columnHeader, FONT.label, text.split('\n').length),
    ...extra,
  });
  body.push([
    heading('Panel No'),
    heading('MLFB', { colSpan: 2 }),
    {},
    verticalText('Serial', COLUMN_WIDTHS[3], HEIGHTS.columnHeader, FONT.label),
    heading('CT\nL1-L2-L3'),
    heading(''),
    heading('VT\nL1-L2-L3'),
    heading('Relay No/ Sayaç No'),
  ]);
  heights.push(HEIGHTS.columnHeader);
  return body.length;
}

// Writes one panel's block starting at `row` and returns the row after it. It depends only on the block,
// so blocks can be written in any order or on any page.
function writePanelBlock(body, heights, row, block) {
  const blockHeight = block.rows.length * HEIGHTS.row;
  block.rows.forEach((cells, i) => {
    const first = i === 0;
    const sectionStart = i % SECTION_ROWS === 0;
    const sectionLabel = SECTION_LABELS[Math.floor(i / SECTION_ROWS) % SECTION_LABELS.length];
    const line = [
      first
        ? {
            text: block.title.replace(/^PANEL /, 'PANEL\n'),
            rowSpan: block.rows.length,
            fontSize: FONT.title,
            margin: textMargin(blockHeight, FONT.title, block.title.startsWith('PANEL ') ? 2 : 1),
          }
        : {},
      sectionStart ? { ...verticalText(sectionLabel, COLUMN_WIDTHS[1], SECTION_ROWS * HEIGHTS.row, FONT.section), rowSpan: SECTION_ROWS } : {},
    ];
    if (block.empty) {
      line.push(
        first
          ? {
              text: EMPTY_PANEL_TEXT,
              colSpan: 6,
              rowSpan: block.rows.length,
              margin: textMargin(blockHeight, FONT.data),
            }
          : {},
        {},
        {},
        {},
        {},
        {},
      );
    } else {
      line.push(
        dataCell(cells.mlfb, cells.idNo ? { fillColor: ID_NO_FILL } : {}),
        dataCell(cells.ctTag, { alignment: 'left' }),
        dataCell(cells.ctSerial),
        dataCell(cells.vtTag, { alignment: 'left' }),
        dataCell(cells.vtSerial),
        dataCell(cells.relay, { alignment: 'left' }),
      );
    }
    body[row + i] = line;
    heights[row + i] = HEIGHTS.row;
  });
  return row + block.rows.length;
}

function dataCell(text, extra = {}) {
  return { text, margin: textMargin(HEIGHTS.row, FONT.data), ...extra };
}

// Top margin that centres `lines` lines of text vertically in a cell of the given height (pdfmake has
// no vertical alignment).
function textMargin(height, fontSize, lines = 1) {
  const top = Math.max(0, (height - lines * fontSize * LINE_HEIGHT) / 2);
  return [0, top, 0, 0];
}

// Text turned 90° anticlockwise, centred in its cell, as the PL's "Serial" heading and section labels.
// The drawing is kept inside the cell's lines; a taller one would push the rows apart.
function verticalText(text, width, cellHeight, fontSize) {
  const w = width - 2 * PADDING_X - LINE.thin;
  const height = cellHeight - 2 * LINE.thick;
  const lines = text.split('\n');
  const lineHeight = fontSize * LINE_HEIGHT;
  const firstBaseline = w / 2 - ((lines.length - 1) * lineHeight) / 2 + fontSize * 0.35;
  const tspans = lines
    .map((line, i) => `<text x="0" y="${(firstBaseline + i * lineHeight).toFixed(2)}" text-anchor="middle">${escapeXml(line)}</text>`)
    .join('');
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${height}" viewBox="0 0 ${w} ${height}">
      <g transform="translate(0 ${height / 2}) rotate(-90)" font-family="Roboto" font-weight="bold" font-size="${fontSize}">${tspans}</g>
    </svg>`,
    width: w,
    height,
  };
}

function escapeXml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
