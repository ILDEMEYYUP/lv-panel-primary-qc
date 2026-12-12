import { request } from './client.js';

export function getDeviceTypes() {
  return request('/api/device-types');
}

export function getImage(id) {
  return request(`/api/images/${encodeURIComponent(id)}`);
}

export function uploadImage({ file, deviceType, orderNo, panelNo }) {
  const form = new FormData();
  form.append('image', file);
  form.append('deviceType', deviceType);
  if (orderNo) form.append('orderNo', orderNo);
  if (panelNo) form.append('panelNo', panelNo);
  return request('/api/images', { method: 'POST', body: form });
}

export function getPendingImages({ limit } = {}) {
  return request(`/api/images/pending${limit ? `?limit=${limit}` : ''}`);
}

export function getPendingCount() {
  return request('/api/images/pending/count');
}
