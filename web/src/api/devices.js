import { request } from './client.js';

// Approves the values of one image into its device record. A 409 means the merge key belongs to a
// device in another panel; the same call with confirmMove: true moves it after the operator agrees.
// Conflicting values are kept by default; the same call with resolveConflicts: { key: 'incoming' }
// writes the new value instead (also for an image that has already been approved).
// deviceId adds the image to that device of the same panel instead of finding it by the merge key:
// for a photo that does not show the ID No.
// imageIds (instead of imageId) approves the photos of one device together; sources names the photo each
// value came from.
// There is no sign-in in this version, so no reviewer is sent; the server stores none.
export function commitDevice({ imageId, imageIds, sources, deviceType, fields, deviceId, confirmMove = false, resolveConflicts }) {
  const images = imageIds ? { imageIds, sources } : { imageId };
  return request('/api/devices/commit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...images, deviceType, fields, deviceId, confirmMove, resolveConflicts }),
  });
}

// Device search: q is a part of a serial number, ID No or designation; type narrows it to one device type.
// Answers { items, hasMore }; each item carries its orderNo and panelNo.
export function searchDevices({ q, type, signal }) {
  const query = new URLSearchParams();
  if (q?.trim()) query.set('q', q.trim());
  if (type) query.set('type', type);
  return request(`/api/devices${query.size ? `?${query}` : ''}`, { signal });
}

// "Düzenle": corrects values of an approved device ({ key: value }, blank clears). Answers { device, changed }.
// A new ID No of another device is refused with 409, like an approval (DEVICE_EXISTS_IN_ANOTHER_PANEL,
// or DEVICE_EXISTS within the panel).
export function editDevice(id, fields) {
  return request(`/api/devices/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
}
