// localStorage can be unavailable (private mode, blocked site data); every access is guarded
// and the app works without it.
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not persisting is acceptable; the in-memory state is still correct.
  }
}

const LAST_PANEL_KEY = 'lvqc.lastPanel';
const PANEL_IMAGES_KEY = 'lvqc.panelImages';

export function loadLastPanel() {
  return read(LAST_PANEL_KEY, null);
}

export function saveLastPanel(panel) {
  write(LAST_PANEL_KEY, panel);
}

// There is no "list photos of a panel" endpoint yet, so the ids of photos uploaded from this
// browser are remembered per panel and re-fetched with GET /api/images/:id.
export function loadPanelImageIds(orderNo, panelNo) {
  return read(PANEL_IMAGES_KEY, {})[`${orderNo}/${panelNo}`] ?? [];
}

export function addPanelImageId(orderNo, panelNo, id) {
  const all = read(PANEL_IMAGES_KEY, {});
  const key = `${orderNo}/${panelNo}`;
  all[key] = [id, ...(all[key] ?? []).filter((x) => x !== id)];
  write(PANEL_IMAGES_KEY, all);
}

export function removePanelImageId(orderNo, panelNo, id) {
  const all = read(PANEL_IMAGES_KEY, {});
  const key = `${orderNo}/${panelNo}`;
  all[key] = (all[key] ?? []).filter((x) => x !== id);
  write(PANEL_IMAGES_KEY, all);
}
