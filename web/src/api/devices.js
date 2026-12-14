import { request } from './client.js';

// Approves the values of one image into its device record. A 409 means the merge key belongs to a
// device in another panel; the same call with confirmMove: true moves it after the operator agrees.
// Conflicting values are kept by default; the same call with resolveConflicts: { key: 'incoming' }
// writes the new value instead (also for an image that has already been approved).
// deviceId adds the image to that device of the same panel instead of finding it by the merge key:
// for a photo that does not show the ID No.
// There is no sign-in in this version, so no reviewer is sent; the server stores none.
export function commitDevice({ imageId, deviceType, fields, deviceId, confirmMove = false, resolveConflicts }) {
  return request('/api/devices/commit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ imageId, deviceType, fields, deviceId, confirmMove, resolveConflicts }),
  });
}
