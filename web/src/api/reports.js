import { request, requestFile } from './client.js';

const reportPath = (orderNo) => `/api/orders/${encodeURIComponent(orderNo)}/report`;

// The report model: the order's panels in PL order with their devices grouped by type.
export function getReportModel(orderNo) {
  return request(reportPath(orderNo));
}

// Downloads the order's primary list as a PDF. Blank report fields never block it; the counts the server
// sends with the file are returned so the screen can say what is still missing.
export async function downloadReportPdf(orderNo) {
  const { blob, headers } = await requestFile(`${reportPath(orderNo)}?format=pdf`);
  saveFile(blob, `${orderNo}_PL.pdf`);
  return {
    incompleteDevices: Number(headers.get('x-report-incomplete-devices')) || 0,
    pendingImages: Number(headers.get('x-report-pending-images')) || 0,
  };
}

function saveFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Released a moment later: some browsers still read the URL after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
