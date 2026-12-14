import { ApiError, request } from './client.js';

export function getDeviceTypes() {
  return request('/api/device-types');
}

export function getImage(id) {
  return request(`/api/images/${encodeURIComponent(id)}`);
}

// XMLHttpRequest, not fetch: its upload events tell when the file has been sent. The server reads the
// photo before it answers, which can take a minute; onSent lets the screen say "okunuyor" meanwhile.
// uploadBatch: the same id on photos chosen together; the server lets one ID No read among them stand in
// for the others as a suggestion.
export function uploadImage({ file, deviceType, orderNo, panelNo, uploadBatch, onSent }) {
  const form = new FormData();
  form.append('image', file);
  form.append('deviceType', deviceType);
  if (orderNo) form.append('orderNo', orderNo);
  if (panelNo) form.append('panelNo', panelNo);
  if (uploadBatch) form.append('uploadBatch', uploadBatch);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/images');
    xhr.responseType = 'json';
    xhr.upload.addEventListener('load', () => onSent?.());
    xhr.addEventListener('error', () => reject(new ApiError(0, 'NETWORK_ERROR', 'Sunucuya ulaşılamadı.')));
    xhr.addEventListener('load', () => {
      const body = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body);
      const { code = 'HTTP_ERROR', message = xhr.statusText } = body?.error ?? {};
      reject(new ApiError(xhr.status, code, message, body));
    });
    xhr.send(form);
  });
}

export function getPendingImages({ limit } = {}) {
  return request(`/api/images/pending${limit ? `?limit=${limit}` : ''}`);
}

export function getPendingCount() {
  return request('/api/images/pending/count');
}
