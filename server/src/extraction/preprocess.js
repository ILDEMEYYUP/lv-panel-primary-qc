import sharp from 'sharp';
import { config } from '../config.js';

// Modele gönderilecek görsel: orijinal dosyadan, EXIF yönü uygulanmış ve istek boyutu için
// küçültülmüş. Başka bir işlem (kırpma, kontrast, eşikleme) yapılmaz.
// Saha fotoğrafları 1200×1600 olduğundan varsayılan sınırda yalnızca döndürülür, küçültülmez.
const JPEG_QUALITY = 92;

export async function prepareForVision(filePath) {
  const buffer = await sharp(filePath, { limitInputPixels: config.quality.maxInputPixels })
    .rotate()
    .resize({
      width: config.gemini.maxSidePx,
      height: config.gemini.maxSidePx,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .jpeg({ quality: JPEG_QUALITY })
    .toBuffer();
  return { buffer, mimeType: 'image/jpeg' };
}
