import ExcelJS from 'exceljs';
import { EMPTY_PANEL_TEXT, SECTION_LABELS, SECTION_ROWS, paginate, panelBlock } from './layout.js';

// The primary list (PL) as an Excel workbook: the same report model and the same layout (layout.js) as the
// PDF, drawn as a worksheet that prints like reference/7024064429_PL.pdf.
//
// The reference was printed from Excel at about 72 %: its 5.8 / 6.4 / 7.7 pt type is 8 / 9 / 11 pt shrunk.
// Excel takes font sizes in steps of 0.5, so the sheet is laid out at 1 / PRINT_SCALE of the PDF's measures
// (in points, measured from the reference) and printed fitted to one page wide, which brings it back to them.
// Arial is named as in the reference; Excel does not embed fonts, so it can be used as is.
const PRINT_SCALE = 0.72;
const at100 = (pt) => pt / PRINT_SCALE;

// Panel No · section label · MLFB · CT tag ("Serial") · CT · VT tag · VT · Relay No / Sayaç No — PDF widths, pt.
const COLUMN_WIDTHS_PT = [51.2, 26.1, 113.3, 27.6, 74.9, 25.0, 80.0, 90.4];
const HEIGHTS_PT = { band: 27, info: 9.7, spacer: 9.7, columnHeader: 21.3, row: 9.25 };
const FONT = { data: 8, label: 9, info: 10, title: 12.5, section: 10.5 };
const COLUMNS = COLUMN_WIDTHS_PT.length;
// US Letter, portrait; PDF margins in inches (left, top, right, bottom).
const PAGE = { paperSize: 1, orientation: 'portrait', margins: [52.8, 25.3, 69.5, 20].map((pt) => pt / 72) };
const ID_NO_FILL = 'FF92D050';
const HEADER_ROWS = 7;

// Excel column width is in characters of the default font (Calibri 11: 7 px per digit plus 5 px of padding).
function columnWidth(pt) {
  const px = (at100(pt) * 96) / 72;
  return Math.round(((px - 5) / 7) * 100) / 100;
}

const font = (size, bold = true) => ({ name: 'Arial', size, bold });
const center = { horizontal: 'center', vertical: 'middle', wrapText: true };
const left = { horizontal: 'left', vertical: 'middle' };
const line = (thick) => ({ style: thick ? 'medium' : 'thin' });

export async function renderReportXlsx(model) {
  return Buffer.from(await buildReportWorkbook(model).xlsx.writeBuffer());
}

// The workbook before it is written; exceljs does not read page breaks back from a file, so tests look here.
export function buildReportWorkbook(model) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'lv-panel-primary-qc';
  const sheet = workbook.addWorksheet(`PL ${model.header.orderNo}`, {
    views: [{ state: 'frozen', ySplit: HEADER_ROWS, showGridLines: false }],
  });
  sheet.columns = COLUMN_WIDTHS_PT.map((pt) => ({ width: columnWidth(pt) }));

  writeHeader(sheet, model.header);
  // Each page holds 7 blocks (layout.js: paginate); a page break follows the last block of every page but the last.
  const pages = paginate(model.panels.map(panelBlock));
  let row = HEADER_ROWS + 1;
  pages.forEach((blocks, index) => {
    for (const block of blocks) row = writePanelBlock(sheet, block, row);
    if (index < pages.length - 1) sheet.getRow(row - 1).addPageBreak();
  });

  const [marginLeft, marginTop, marginRight, marginBottom] = PAGE.margins;
  sheet.pageSetup = {
    paperSize: PAGE.paperSize,
    orientation: PAGE.orientation,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: marginLeft, top: marginTop, right: marginRight, bottom: marginBottom, header: 0.1, footer: 0.1 },
    printArea: `A1:H${row - 1}`,
    printTitlesRow: `1:${HEADER_ROWS}`,
  };
  // The page number cannot live in repeated title rows; Excel prints it in the page header instead.
  sheet.headerFooter = { oddHeader: '&R&"Arial"&8Page: &P /&N' };
  return workbook;
}

// The PL header, rows 1–7, repeated on every printed page (print titles): a blank band, the order block,
// a spacer and the column headings.
function writeHeader(sheet, header) {
  sheet.mergeCells(1, 1, 1, COLUMNS);
  sheet.getRow(1).height = at100(HEIGHTS_PT.band);
  frame(sheet, 1, 1, { top: true, bottom: true });

  const lines = [
    ['Sip No / Order No:', header.orderNo],
    ['Müşteri / Customer :', header.customer],
    ['Pano Tipi / Cubicle Type:', header.cubicleType],
    ['Kontrol Eden / Controlled by:', header.controlledBy],
  ];
  lines.forEach(([label, value], i) => {
    const r = 2 + i;
    sheet.getRow(r).height = at100(HEIGHTS_PT.info);
    sheet.mergeCells(r, 1, r, 3);
    sheet.mergeCells(r, 4, r, 7);
    Object.assign(sheet.getCell(r, 1), { value: label, font: font(FONT.label), alignment: left });
    Object.assign(sheet.getCell(r, 4), { value: value ?? '', font: font(FONT.info, false), alignment: center });
    for (let c = 1; c <= COLUMNS; c++) {
      sheet.getCell(r, c).border = {
        left: c === 1 ? line(true) : c === 4 || c === COLUMNS ? line(false) : undefined,
        right: c === COLUMNS ? line(true) : c === 7 ? line(false) : undefined,
        // The labels sit on the background; the values and the page cell are boxed.
        top: i === 0 ? line(true) : c >= 4 ? line(false) : undefined,
        bottom: i === lines.length - 1 ? line(true) : c >= 4 && c <= 7 ? line(false) : undefined,
      };
    }
  });
  sheet.mergeCells(2, COLUMNS, 1 + lines.length, COLUMNS);

  sheet.mergeCells(6, 1, 6, COLUMNS);
  sheet.getRow(6).height = at100(HEIGHTS_PT.spacer);
  frame(sheet, 6, 6, { top: true, bottom: true });

  const r = HEADER_ROWS;
  sheet.getRow(r).height = at100(HEIGHTS_PT.columnHeader);
  sheet.mergeCells(r, 2, r, 3);
  const headings = ['Panel No', 'MLFB', null, 'Serial', 'CT\nL1-L2-L3', '', 'VT\nL1-L2-L3', 'Relay No/ Sayaç No'];
  headings.forEach((text, i) => {
    if (text === null) return;
    const cell = sheet.getCell(r, i + 1);
    cell.value = text;
    cell.font = font(FONT.label);
    // "Serial" stands on its side in a narrow column, as in the reference.
    cell.alignment = text === 'Serial' ? { ...center, textRotation: 90 } : center;
  });
  frame(sheet, r, r, { top: true, bottom: true });
}

// Writes one panel's block starting at startRow and returns the row after it. It depends only on the block
// (layout.js: panelBlock), so blocks can be written in any order or on any page.
export function writePanelBlock(sheet, block, startRow) {
  const endRow = startRow + block.rows.length - 1;
  block.rows.forEach((cells, i) => {
    const r = startRow + i;
    sheet.getRow(r).height = at100(HEIGHTS_PT.row);
    if (block.empty) return;
    const values = [cells.mlfb, cells.ctTag, cells.ctSerial, cells.vtTag, cells.vtSerial, cells.relay];
    const aligns = [center, left, center, left, center, left];
    values.forEach((value, j) => {
      const cell = sheet.getCell(r, 3 + j);
      cell.value = value;
      cell.font = font(FONT.data);
      cell.alignment = aligns[j];
    });
    if (cells.idNo) sheet.getCell(r, 3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ID_NO_FILL } };
  });

  sheet.mergeCells(startRow, 1, endRow, 1);
  Object.assign(sheet.getCell(startRow, 1), {
    value: block.title.replace(/^PANEL /, 'PANEL\n'),
    font: font(FONT.title),
    alignment: center,
  });
  for (let r = startRow; r <= endRow; r += SECTION_ROWS) {
    sheet.mergeCells(r, 2, Math.min(r + SECTION_ROWS - 1, endRow), 2);
    Object.assign(sheet.getCell(r, 2), {
      value: SECTION_LABELS[((r - startRow) / SECTION_ROWS) % SECTION_LABELS.length],
      font: font(FONT.section),
      alignment: { ...center, textRotation: 90 },
    });
  }
  if (block.empty) {
    sheet.mergeCells(startRow, 3, endRow, COLUMNS);
    Object.assign(sheet.getCell(startRow, 3), { value: EMPTY_PANEL_TEXT, font: font(FONT.data), alignment: center });
  }
  frame(sheet, startRow, endRow, { top: true, bottom: true });
  return endRow + 1;
}

// Lines of rows from..to: thin inside, thick (medium) round the table's sides and, when asked, above and below.
// Excel draws a merged cell's border from its own cells, so every cell gets its lines.
function frame(sheet, from, to, { top, bottom }) {
  for (let r = from; r <= to; r++) {
    for (let c = 1; c <= COLUMNS; c++) {
      sheet.getCell(r, c).border = {
        left: line(c === 1),
        right: line(c === COLUMNS),
        top: line(top && r === from),
        bottom: line(bottom && r === to),
      };
    }
  }
}
