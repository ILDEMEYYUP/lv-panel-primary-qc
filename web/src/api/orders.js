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

export function listPanels(orderNo) {
  return request(`${orderPath(orderNo)}/panels`);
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
