import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const num = (value, fallback) => (value === undefined || value === '' ? fallback : Number(value));

export const config = {
  port: num(process.env.PORT, 3000),
  uploadDir: path.resolve(serverRoot, process.env.UPLOAD_DIR || 'uploads'),
  maxUploadBytes: num(process.env.MAX_UPLOAD_MB, 15) * 1024 * 1024,

  // Eşikler reference/photos altındaki gerçek saha fotoğraflarıyla kalibre edildi
  // (parlaklık 112–162, netlik 83–1095 aralığında çıktı).
  quality: {
    maxInputPixels: num(process.env.QUALITY_MAX_INPUT_PIXELS, 50_000_000),
    minShortSidePx: num(process.env.QUALITY_MIN_SHORT_SIDE_PX, 600),
    minBrightness: num(process.env.QUALITY_MIN_BRIGHTNESS, 50),
    maxBrightness: num(process.env.QUALITY_MAX_BRIGHTNESS, 230),
    minSharpness: num(process.env.QUALITY_MIN_SHARPNESS, 25),
  },

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: num(process.env.DB_PORT, 1433),
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'lv_panel_qc',
    // Docker'daki SQL Server self-signed sertifika kullanır; production'da false yapılmalı.
    trustServerCertificate: process.env.DB_TRUST_SERVER_CERT !== 'false',
    logging: process.env.DB_LOGGING === 'true',
  },

  webp: {
    quality: num(process.env.WEBP_QUALITY, 80),
    maxSidePx: num(process.env.WEBP_MAX_SIDE_PX, 2560),
  },
};
