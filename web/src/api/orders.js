import { request } from './client.js';

// Orders and panels are addressed by their numbers; a panel number is only unique within its order.
const orderPath = (orderNo) => `/api/orders/${encodeURIComponent(orderNo)}`;
const panelPath = (orderNo, panelNo) => `${orderPath(orderNo)}/panels/${encodeURIComponent(panelNo)}`;

export function listOrders({ q, signal } = {}) {
  const query = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return request(`/api/orders${query}`, { signal });
}

export function getOrder(orderNo) {
  return request(orderPath(orderNo));
}

// Orders and panels are registered explicitly; an upload never creates them.
export function createOrder({ orderNo, customer, cubicleType, controlledBy }) {
  return postJson('/api/orders', { orderNo, customer, cubicleType, controlledBy });
}

export function listPanels(orderNo) {
  return request(`${orderPath(orderNo)}/panels`);
}

export function createPanel(orderNo, panelNo) {
  return postJson(`${orderPath(orderNo)}/panels`, { panelNo });
}

function postJson(path, body) {
  return request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

export function getPanel(orderNo, panelNo) {
  return request(panelPath(orderNo, panelNo));
}

export function listPanelImages(orderNo, panelNo) {
  return request(`${panelPath(orderNo, panelNo)}/images`);
}

export function listPanelDevices(orderNo, panelNo) {
  return request(`${panelPath(orderNo, panelNo)}/devices`);
}

// Marks a panel as having no primary devices, or takes the mark back; answers the panel.
// A panel with devices is refused (409 PANEL_HAS_DEVICES).
export function setPanelEmpty(orderNo, panelNo, isEmpty) {
  return request(panelPath(orderNo, panelNo), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ isEmpty }),
  });
}
