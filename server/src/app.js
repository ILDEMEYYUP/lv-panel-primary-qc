import express from 'express';
import { dataSource } from './db/dataSource.js';
import { HttpError } from './errors.js';
import { router as activityRouter } from './routes/activity.js';
import { router as devicesRouter } from './routes/devices.js';
import { router as imagesRouter } from './routes/images.js';
import { router as ordersRouter } from './routes/orders.js';
import { router as reportsRouter } from './routes/reports.js';

export function createApp() {
  const app = express();
  app.use(express.json());

  app.get('/', (req, res) => {
    res.json({
      name: 'lv-panel-primary-qc-server',
      endpoints: [
        'GET  /api/health',
        'GET  /api/device-types',
        'POST /api/images',
        'GET  /api/images/pending?limit=',
        'GET  /api/images/pending/count',
        'GET  /api/images/:id',
        'GET  /api/images/:id/file',
        'DELETE /api/images/:id',
        'POST /api/images/:id/move',
        'POST /api/images/:id/confirm-panel',
        'POST /api/images/:id/review',
        'GET  /api/orders?q=',
        'POST /api/orders',
        'GET  /api/orders/:orderNo',
        'GET  /api/orders/:orderNo/panels',
        'POST /api/orders/:orderNo/panels',
        'GET  /api/orders/:orderNo/panels/:panelNo',
        'PATCH /api/orders/:orderNo/panels/:panelNo',
        'GET  /api/orders/:orderNo/panels/:panelNo/images',
        'GET  /api/orders/:orderNo/panels/:panelNo/devices',
        'GET  /api/orders/:orderNo/report?format=json|pdf|xlsx',
        'GET  /api/devices?q=&type=&orderNo=&panelNo=&limit=',
        'POST /api/devices/commit',
        'GET  /api/devices/:id',
        'PATCH /api/devices/:id',
        'GET  /api/activity?limit=',
      ],
    });
  });
  app.get('/api/health', async (req, res) => {
    try {
      await dataSource.query('SELECT 1');
      res.json({ status: 'ok', db: 'ok' });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'unavailable' });
    }
  });
  app.use('/api', imagesRouter);
  app.use('/api', ordersRouter);
  app.use('/api', devicesRouter);
  app.use('/api', reportsRouter);
  app.use('/api', activityRouter);

  app.use((req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint does not found.' } });
  });

  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message }, ...err.extra });
    }
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } });
  });

  return app;
}
