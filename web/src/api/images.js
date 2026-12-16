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

const imagePath = (id) => `/api/images/${encodeURIComponent(id)}`;

function postJson(path, body = {}) {
  return request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

// A photo waiting for review that should not have been uploaded: its record and files are deleted.
// An approved photo is refused (409 IMAGE_ALREADY_REVIEWED).
export function removeImage(id) {
  return request(imagePath(id), { method: 'DELETE' });
}

// A photo waiting for review moves to another registered panel; answers the photo.
export function moveImage(id, { orderNo, panelNo }) {
  return postJson(`${imagePath(id)}/move`, { orderNo, panelNo });
}

// A panel label photo: the panel it was uploaded to is right, the number read from the label is not.
export function confirmLabelPanel(id) {
  return postJson(`${imagePath(id)}/confirm-panel`);
}

// Approves a photo that is not of a device (the panel label) with these values; answers the photo.
export function reviewImage(id, fields) {
  return postJson(`${imagePath(id)}/review`, { fields });
}
