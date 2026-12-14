import sharp from 'sharp';
import { config } from '../config.js';


// - EXIF yönü uygulanır (telefon fotoğrafları yan/ters kaydedilmesin)
// - Uzun kenar maxSidePx'e küçültülür, küçük görseller büyütülmez
// Not: görsel okuma her zaman orijinal dosya üzerinde çalışır; WebP kayıplı
// sıkıştırma olduğu için yalnızca saklama/görüntüleme amaçlıdır.
export async function convertToWebp(buffer) {
  const { data, info } = await sharp(buffer, { limitInputPixels: config.quality.maxInputPixels })
    .rotate()
    .resize({
      width: config.webp.maxSidePx,
      height: config.webp.maxSidePx,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: config.webp.quality })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: data,
    ext: '.webp',
    mimeType: 'image/webp',
    width: info.width,
    height: info.height,
    size: info.size,
  };
}
