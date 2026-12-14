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
    // Kabul edilen ama okuma güvenilirliğini düşüren aralık: bu sınırların dışındaki fotoğrafın
    // okunan alanları skordan puan kaybeder (extraction/score.js).
    lowBrightness: num(process.env.QUALITY_LOW_BRIGHTNESS, 70),
    highBrightness: num(process.env.QUALITY_HIGH_BRIGHTNESS, 210),
    lowSharpness: num(process.env.QUALITY_LOW_SHARPNESS, 50),
  },

  // Görselden alan okuma (Gemini REST API). Anahtar ya da model yoksa okuma yapılmaz,
  // yükleme yine başarılı olur ve alanlar elle girilir.
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || null,
    model: process.env.GEMINI_MODEL || null,
    baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
    // Ölçülen başarılı okumalar 19–122 sn sürdü; 503 ve zaman aşımında bir kez yeniden denenir (vision.js).
    timeoutMs: num(process.env.GEMINI_TIMEOUT_MS, 120_000),
    maxSidePx: num(process.env.GEMINI_MAX_SIDE_PX, 2048),
  },

  // İkinci okuyucu: ocr-service/ (PaddleOCR). Adres yoksa OCR yapılmaz; servis kapalıysa da yükleme etkilenmez.
  ocr: {
    url: process.env.OCR_URL || null,
    timeoutMs: num(process.env.OCR_TIMEOUT_MS, 60_000),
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
