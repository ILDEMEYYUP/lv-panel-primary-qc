export function orderPath(orderNo) {
  return `/orders/${encodeURIComponent(orderNo)}`;
}

// imageId opens the workspace with that photo selected; from names the list the operator came from
// (only 'pending' for now), so the workspace can say so and link back.
export function panelPath({ orderNo, panelNo, imageId, from }) {
  const path = `${orderPath(orderNo)}/panels/${encodeURIComponent(panelNo)}`;
  const query = new URLSearchParams();
  if (imageId) query.set('image', imageId);
  if (from) query.set('from', from);
  return query.size ? `${path}?${query}` : path;
}

export function reportPath(orderNo) {
  return `${orderPath(orderNo)}/report`;
}
