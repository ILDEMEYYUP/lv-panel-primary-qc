// The menu badge shows the pending count. Screens that change it (an upload, later a commit)
// announce it, and the shell re-reads the count instead of each screen keeping its own copy.
const EVENT = 'lvqc:pending-changed';

export function notifyPendingChanged() {
  window.dispatchEvent(new Event(EVENT));
}

export function onPendingChanged(handler) {
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
