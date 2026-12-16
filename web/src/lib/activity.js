import { dative } from './turkishSuffix.js';
import { fieldLabel } from './labels.js';

// One line of "Son işlemler" for an event of GET /api/activity: what happened and where.
//   "OE/261006500143 kaydedildi · Pano 1", "Pano etiketi okundu · Pano 1"
// The panel opens on a click; a label event opens with its photo selected.
const TEXTS = {
  device_created: (e) => `${e.mergeKey} kaydedildi`,
  device_completed: (e) => `${e.mergeKey} tamamlandı`,
  device_edited: (e) => `${e.mergeKey} elle düzeltildi${e.keys.length ? ` (${e.keys.map((k) => fieldLabel(k)).join(', ')})` : ''}`,
  label_uploaded: () => 'Pano etiketi yüklendi',
  label_read: () => 'Pano etiketi okundu',
  label_approved: () => 'Pano etiketi onaylandı',
};

// The indicator colour of an event (iX theme tokens): done in green, corrections and labels in neutral tones.
const COLORS = {
  device_created: '--si-sys-color-background-accent',
  device_completed: '--si-sys-color-background-success',
  device_edited: '--si-sys-color-background-warning',
  label_uploaded: '--si-sys-color-background-neutral',
  label_read: '--si-sys-color-background-neutral',
  label_approved: '--si-sys-color-background-success',
};

export function activityText(event) {
  const what = TEXTS[event.type]?.(event) ?? event.type;
  return `${what} · Pano ${event.panelNo}`;
}

export function activityColor(event) {
  return COLORS[event.type];
}

// "Pano 1'e git": the accessible name of the event's link.
export function activityTarget(event) {
  const panel = `Pano ${event.panelNo}`;
  return dative(panel) ? `${dative(panel)} git` : `${panel} panosunu aç`;
}

// The time of an event: "22:24" today, "dün 22:24" yesterday, "14.12 09:05" before that.
export function activityTime(iso, now = new Date()) {
  const at = new Date(iso);
  const two = (n) => String(n).padStart(2, '0');
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) return time;
  if (days === 1) return `dün ${time}`;
  return `${two(at.getDate())}.${two(at.getMonth() + 1)} ${time}`;
}

// Progress of an order: completed panels over all of its panels, 0–100 (0 with no panel yet).
export function orderProgress({ panelCount, completedPanelCount }) {
  return panelCount > 0 ? Math.round((completedPanelCount / panelCount) * 100) : 0;
}

// "4 pano · 2 cihaz · 1 eksik", with the photos waiting for review when there are any.
export function orderCounts({ panelCount, deviceCount, incompleteDeviceCount, pendingCount }) {
  return [
    `${panelCount} pano`,
    `${deviceCount} cihaz`,
    incompleteDeviceCount > 0 && `${incompleteDeviceCount} eksik`,
    pendingCount > 0 && `${pendingCount} onay bekliyor`,
  ]
    .filter(Boolean)
    .join(' · ');
}
