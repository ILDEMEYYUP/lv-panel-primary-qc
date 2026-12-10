import express from 'express';
import { dataSource } from './db/dataSource.js';
import { HttpError } from './errors.js';
import { router as imagesRouter } from './routes/images.js';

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
        'GET  /api/images/:id',
        'GET  /api/images/:id/file',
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

  app.use((req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint does not found.' } });
  });

  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    }
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } });
  });

  return app;
}
