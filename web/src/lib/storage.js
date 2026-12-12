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
const REVIEWER_KEY = 'lvqc.reviewer';

// There is no sign-in yet: the operator types their name once and it is sent as reviewedBy.
export function loadReviewer() {
  return read(REVIEWER_KEY, '');
}

export function saveReviewer(name) {
  write(REVIEWER_KEY, name);
}

export function loadLastPanel() {
  return read(LAST_PANEL_KEY, null);
}

export function saveLastPanel(panel) {
  write(LAST_PANEL_KEY, panel);
}
