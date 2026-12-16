import { Router } from 'express';
import { HttpError } from '../errors.js';
import { renderReportPdf } from '../report/pdf.js';
import { buildReportModel } from '../report/reportModel.js';
import { renderReportXlsx } from '../report/xlsx.js';

export const router = Router();

// The files, both drawn from the same report model and layout (report/layout.js).
const FILES = {
  pdf: { render: renderReportPdf, contentType: 'application/pdf' },
  xlsx: {
    render: renderReportXlsx,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
};
const FORMATS = ['json', ...Object.keys(FILES)];

// The primary list (PL) of an order. format=json (default) is the report model itself — the preview and
// the list of devices with blank report fields; format=pdf and format=xlsx are the files for the customer.
// Blank fields never block the report: the file is produced as it is, and the response headers say how many
// devices are incomplete and how many images still wait for review (details in the JSON model).
router.get('/orders/:orderNo/report', async (req, res) => {
  const format = req.query.format ?? 'json';
  if (!FORMATS.includes(format)) {
    throw new HttpError(400, 'INVALID_REPORT_FORMAT', `format must be one of: ${FORMATS.join(', ')}.`, { field: 'format' });
  }
  const { orderNo } = req.params;
  const model = await buildReportModel(orderNo);
  if (!model) throw new HttpError(404, 'ORDER_NOT_FOUND', `Order ${orderNo} is not registered.`, { orderNo });

  if (format === 'json') return res.json(model);

  const file = FILES[format];
  const body = await file.render(model);
  res
    .set({
      'Content-Type': file.contentType,
      'Content-Disposition': `attachment; filename="${orderNo}_PL.${format}"`,
      'X-Report-Incomplete-Devices': String(model.summary.incompleteDeviceCount),
      'X-Report-Pending-Images': String(model.summary.pendingImageCount),
    })
    .send(body);
});
