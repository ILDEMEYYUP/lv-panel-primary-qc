// Where each value of the report model goes in the primary list (PL) grid, shared by the PDF and Excel
// renderers so the layout is written once. Taken from reference/7024064429_PL.pdf:
//  - a panel is a block of 8 rows: "No & Rating" (rows 0–3) and "MLFB" (rows 4–7) of its breaker,
//  - the current transformer, voltage transformer and relay columns list one device per row from the top,
//  - 7 blocks per page; the rest of a page is filled with blank blocks, as in the PL template.
export const BLOCK_ROWS = 8;
export const SECTION_ROWS = 4;
export const BLOCKS_PER_PAGE = 7;
export const ROWS_PER_PAGE = BLOCK_ROWS * BLOCKS_PER_PAGE;
export const SECTION_LABELS = ['No &\nRating', 'MLFB'];
export const EMPTY_PANEL_TEXT = 'PRİMER LİSTEYE YAZILACAK CİHAZ YOKTUR.';

// The breaker's rows within its block; the ID No row is the one that may be filled green.
const BREAKER_ROWS = ['tag', 'designation', 'ratedCurrent', null, 'idNo', 'productCode', 'productOptions', null];
export const ID_NO_ROW = BREAKER_ROWS.indexOf('idNo');

// Assumption, observed in the reference PL and not stated anywhere: the ID No cell of a 3WA breaker is green,
// that of a 3VA breaker (panels 15.MA001 / 15.PA001) is not. A breaker without an MLFB is not filled either.
export function hasGreenIdNo(breaker) {
  return /^3WA/.test(breaker?.productCode ?? '');
}

// "PANEL NO:1" for a plain panel number; names such as "15.MA001" are printed as they are.
export function panelTitle(panelNo) {
  return /^\d+$/.test(panelNo) ? `PANEL NO:${panelNo}` : panelNo;
}

// The rows of one panel's block. One block per breaker; a panel with more transformers or relays than
// fit in its blocks gets another block, so nothing is cut off.
//   { title, empty, rows: [{ mlfb, idNo, ctTag, ctSerial, vtTag, vtSerial, relay }] }
// idNo marks the green ID No cell (hasGreenIdNo).
export function panelBlock(panel) {
  const {
    circuit_breaker: breakers = [],
    current_transformer: cts = [],
    voltage_transformer: vts = [],
    relay: relays = [],
  } = panel.devices;
  const title = panelTitle(panel.panelNo);
  if (panel.isEmpty) return { title, empty: true, rows: blankRows(BLOCK_ROWS) };

  const longestColumn = Math.max(cts.length, vts.length, relays.length);
  const blocks = Math.max(1, breakers.length, Math.ceil(longestColumn / BLOCK_ROWS));
  const rows = Array.from({ length: blocks * BLOCK_ROWS }, (_, i) => {
    const breaker = breakers[Math.floor(i / BLOCK_ROWS)];
    const key = BREAKER_ROWS[i % BLOCK_ROWS];
    return {
      mlfb: (breaker && key && breaker[key]) || '',
      idNo: i % BLOCK_ROWS === ID_NO_ROW && hasGreenIdNo(breaker),
      ctTag: cts[i]?.designation ?? '',
      ctSerial: cts[i]?.serialNumber ?? '',
      vtTag: vts[i]?.designation ?? '',
      vtSerial: vts[i]?.serialNumber ?? '',
      relay: relays[i] ? [relays[i].designation, relays[i].serialNumber].filter(Boolean).join(':') : '',
    };
  });
  return { title, empty: false, rows };
}

// Panel blocks split into pages of ROWS_PER_PAGE rows; a block is never split across pages.
// Each page is topped up with blank blocks, like the unused blocks of the PL template.
export function paginate(blocks) {
  const pages = [];
  let page = [];
  let used = 0;
  for (const block of blocks) {
    if (used > 0 && used + block.rows.length > ROWS_PER_PAGE) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(block);
    used += block.rows.length;
  }
  if (page.length > 0 || pages.length === 0) pages.push(page);
  return pages.map((blocksOfPage) => {
    const rows = blocksOfPage.reduce((sum, b) => sum + b.rows.length, 0);
    const fillers = Math.max(0, Math.floor((ROWS_PER_PAGE - rows) / BLOCK_ROWS));
    return [...blocksOfPage, ...Array.from({ length: fillers }, blankBlock)];
  });
}

function blankBlock() {
  return { title: '', empty: false, rows: blankRows(BLOCK_ROWS) };
}

function blankRows(count) {
  return Array.from({ length: count }, () => ({
    mlfb: '',
    idNo: false,
    ctTag: '',
    ctSerial: '',
    vtTag: '',
    vtSerial: '',
    relay: '',
  }));
}
