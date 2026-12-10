import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png']);
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return cb(new HttpError(415, 'UNSUPPORTED_FORMAT', 'Only JPG, JPEG, and PNG files are accepted.'));
    }
    cb(null, true);
  },
});

// Uzantı ve MIME tipi istemciden gelir, güvenilmez; asıl format dosyanın ilk byte'larından belirlenir.
export function detectImageFormat(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', mimeType: 'image/jpeg' };
  }
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buffer.length >= 8 && pngSignature.every((byte, i) => buffer[i] === byte)) {
    return { ext: '.png', mimeType: 'image/png' };
  }
  return null;
}

export function singleImage(fieldName) {
  const handler = upload.single(fieldName);
  return (req, res, next) => {
    handler(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          const maxMb = config.maxUploadBytes / 1024 / 1024;
          return next(new HttpError(413, 'FILE_TOO_LARGE', `file size couldb be max ${maxMb} MB `));
        }
        return next(new HttpError(400, err.code, err.message));
      }
      if (err) return next(err);
      if (!req.file) {
        return next(new HttpError(400, 'FILE_REQUIRED', `"${fieldName}" An image must be uploaded to this field.`));
      }
      const format = detectImageFormat(req.file.buffer);
      if (!format) {
        return next(new HttpError(415, 'UNSUPPORTED_FORMAT', 'The file does not  a valid JPG/PNG image.'));
      }
      req.file.detected = format;
      next();
    });
  };
}
