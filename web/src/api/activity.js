import { request } from './client.js';

// The latest events across all orders, newest first: devices recorded, completed and corrected, panel labels
// read and approved. Each names its order and panel.
export function getActivity({ limit } = {}) {
  return request(`/api/activity${limit ? `?limit=${limit}` : ''}`);
}
