export function orderPath(orderNo) {
  return `/orders/${encodeURIComponent(orderNo)}`;
}

export function panelPath({ orderNo, panelNo, imageId }) {
  const path = `${orderPath(orderNo)}/panels/${encodeURIComponent(panelNo)}`;
  return imageId ? `${path}?image=${encodeURIComponent(imageId)}` : path;
}

export function reportPath(orderNo) {
  return `${orderPath(orderNo)}/report`;
}
