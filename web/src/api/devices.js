import { request } from './client.js';

// Approves the values of one image into its device record. A 409 means the merge key belongs to a
// device in another panel; the same call with confirmMove: true moves it after the operator agrees.
export function commitDevice({ imageId, deviceType, fields, reviewedBy, confirmMove = false }) {
  return request('/api/devices/commit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ imageId, deviceType, fields, reviewedBy, confirmMove }),
  });
}
