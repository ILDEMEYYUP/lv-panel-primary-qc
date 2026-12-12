export function panelPath({ orderNo, panelNo }) {
  return `/orders/${encodeURIComponent(orderNo)}/panels/${encodeURIComponent(panelNo)}`;
}

export function reportPath(orderNo) {
  return `/orders/${encodeURIComponent(orderNo)}/report`;
}
