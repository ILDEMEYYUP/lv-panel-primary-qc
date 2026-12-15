import { Router } from 'express';
import { HttpError } from '../errors.js';
import { renderReportPdf } from '../report/pdf.js';
import { buildReportModel } from '../report/reportModel.js';

export const router = Router();

const FORMATS = ['json', 'pdf'];

// The primary list (PL) of an order. format=json (default) is the report model itself — the preview and
// the list of devices with blank report fields; format=pdf is the file for the customer.
// Blank fields never block the report: the PDF is produced as it is, and the response headers say how many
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

  const pdf = await renderReportPdf(model);
  res
    .set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${orderNo}_PL.pdf"`,
      'X-Report-Incomplete-Devices': String(model.summary.incompleteDeviceCount),
      'X-Report-Pending-Images': String(model.summary.pendingImageCount),
    })
    .send(pdf);
});
