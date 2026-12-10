import sharp from 'sharp';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

// Analiz küçültülmüş gri tonlu kopya üzerinde yapılır; hem hızlı hem de
// netlik ölçümü fotoğrafın çözünürlüğünden bağımsız olur.
const ANALYSIS_SIDE_PX = 1024;

export async function analyzeImage(buffer) {
  const { maxInputPixels } = config.quality;

  let meta;
  try {
    meta = await sharp(buffer).metadata();
  } catch {
    throw new HttpError(415, 'IMAGE_DECODE_FAILED', 'The image could not be read; the file may be corrupted.');
  }
  if (meta.width * meta.height > maxInputPixels) {
    const maxMp = Math.round(maxInputPixels / 1_000_000);
    throw new HttpError(413, 'IMAGE_DIMENSIONS_TOO_LARGE', `Image size could be max ${maxMp} Mb`);
  }

  let raw;
  try {
    raw = await sharp(buffer, { limitInputPixels: maxInputPixels })
      .rotate()
      .resize({ width: ANALYSIS_SIDE_PX, height: ANALYSIS_SIDE_PX, fit: 'inside', withoutEnlargement: true })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new HttpError(415, 'IMAGE_DECODE_FAILED', 'The image could not be read; the file may be corrupted.');
  }

  return {
    width: meta.width,
    height: meta.height,
    brightness: round(meanBrightness(raw.data)),
    sharpness: round(laplacianVariance(raw.data, raw.info.width, raw.info.height)),
  };
}

// Kontroller ucuzdan pahalıya ve en açıklayıcı hatadan başlayarak sıralı:
// karanlık bir görüntü aynı zamanda düşük netlik de verir, kullanıcıya "karanlık" denmeli.
export function findQualityIssue({ width, height, brightness, sharpness }) {
  const q = config.quality;
  if (Math.min(width, height) < q.minShortSidePx) {
    return new HttpError(422, 'IMAGE_RESOLUTION_TOO_LOW',
      `The image resolution is very low (${width}x${height}). The shorter side must be at least ${q.minShortSidePx} piksel.`);
  }
  if (brightness < q.minBrightness) {
    return new HttpError(422, 'IMAGE_TOO_DARK',
      'The photo is too dark. Please take it again in a better-lit area or using the flash..');
  }
  if (brightness > q.maxBrightness) {
    return new HttpError(422, 'IMAGE_TOO_BRIGHT',
      'The image is too bright. Take the photo again, avoiding direct light or flash reflections.');
  }
  if (sharpness < q.minSharpness) {
    return new HttpError(422, 'IMAGE_TOO_BLURRY',
      'The image is blurry. Hold the camera steady and refocus on the label.');
  }
  return null;
}

export async function assertImageQuality(buffer) {
  const metrics = await analyzeImage(buffer);
  const issue = findQualityIssue(metrics);
  if (issue) throw issue;
  return metrics;
}

function meanBrightness(pixels) {
  let sum = 0;
  for (let i = 0; i < pixels.length; i++) sum += pixels[i];
  return sum / pixels.length;
}

// Laplacian varyansı: kenar geçişleri ne kadar keskinse değer o kadar yüksek olur.
function laplacianVariance(pixels, width, height) {
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = pixels[i - width] + pixels[i + width] + pixels[i - 1] + pixels[i + 1] - 4 * pixels[i];
      sum += v;
      sumSq += v * v;
      count++;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

function round(value) {
  return Math.round(value * 10) / 10;
}
