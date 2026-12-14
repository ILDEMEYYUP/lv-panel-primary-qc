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

// OCR için etiket bölgesi ham piksel taramasıyla bulunur: görsel 800 px genişliğe küçültülür,
// renge uyan pikseller bağlı bileşenlere ayrılır ve her bileşen etikete benzerliğe göre elenir
// (LABEL_SHAPE). Kalanların en büyük ikisinin kutusu tam ölçeğe taşınır ve %10 genişletilir.
const SCAN_WIDTH = 800;
const PAD_RATIO = 0.1;
const MAX_CROPS = 2;

// Etiket temiz bir dikdörtgendir ve üzerinde basılı koyu yazı vardır; kesicinin açık gri gövdesi
// parlaklık testini geçse de düzensizdir ve neredeyse tek renktir (koyu piksel oranı ~0).
// En-boy oranı uzun kenar / kısa kenardır: 3WA yan etiketi dik, akım trafosu etiketi 90° dönük olabilir.
const LABEL_SHAPE = {
  minFill: 0.75, // bileşen pikselleri / kutu alanı
  area: [0.02, 0.25], // kutu alanı / kare alanı
  aspect: [1.0, 4.0],
  darkLuma: 100,
  dark: [0.03, 0.35], // kutu içinde luma < darkLuma piksel oranı
};

// Beyaz kargo/ürün etiketi (3WA numarası, ID No): parlak ve renksiz.
const isWhite = (r, g, b) => {
  const max = Math.max(r, g, b);
  return max > 190 && max - Math.min(r, g, b) < 35;
};

// Sarı tanımlama etiketi (-QA1 -LBB01).
const isYellow = (r, g, b) => r > 140 && g > 110 && b < 110 && r - b > 60 && g - b > 40;

// En fazla iki aday kesit (PNG), en olası önce; bulunamazsa boş dizi.
export function cropWhiteLabel(filePath) {
  return cropLabels(filePath, isWhite);
}

export function cropYellowLabel(filePath) {
  return cropLabels(filePath, isYellow);
}

async function cropLabels(filePath, matches) {
  // EXIF yönü bir kez uygulanır; tarama ve kesit aynı (döndürülmüş) koordinatlarda çalışır.
  const full = await sharp(filePath, { limitInputPixels: config.quality.maxInputPixels })
    .rotate()
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = full.info;
  const raw = { raw: { width, height, channels: 3 } };

  const scan = await sharp(full.data, raw).resize({ width: SCAN_WIDTH }).raw().toBuffer({ resolveWithObject: true });
  const boxes = labelComponents(scan.data, scan.info.width, scan.info.height, matches).slice(0, MAX_CROPS);

  const scale = width / scan.info.width;
  return Promise.all(
    boxes.map((box) => {
      const padX = (box.maxX - box.minX + 1) * PAD_RATIO;
      const padY = (box.maxY - box.minY + 1) * PAD_RATIO;
      const left = Math.max(0, Math.floor((box.minX - padX) * scale));
      const top = Math.max(0, Math.floor((box.minY - padY) * scale));
      const right = Math.min(width, Math.ceil((box.maxX + 1 + padX) * scale));
      const bottom = Math.min(height, Math.ceil((box.maxY + 1 + padY) * scale));
      return sharp(full.data, raw)
        .extract({ left, top, width: right - left, height: bottom - top })
        .png()
        .toBuffer();
    }),
  );
}

// Renge uyan piksellerin 4-komşulu bağlı bileşenleri { minX, minY, maxX, maxY, pixelCount };
// LABEL_SHAPE'ten geçenler, en çok piksellisi önce.
function labelComponents(data, width, height, matches) {
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < mask.length; i++, p += 3) {
    if (matches(data[p], data[p + 1], data[p + 2])) mask[i] = 1;
  }

  const frameArea = width * height;
  const stack = new Int32Array(frameArea);
  const accepted = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    mask[start] = 2;
    stack[0] = start;
    let size = 1;
    let pixels = 0;
    let left = width;
    let right = 0;
    let top = height;
    let bottom = 0;
    while (size > 0) {
      const i = stack[--size];
      const x = i % width;
      const y = (i - x) / width;
      pixels++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x > 0 && mask[i - 1] === 1) (mask[i - 1] = 2), (stack[size++] = i - 1);
      if (x < width - 1 && mask[i + 1] === 1) (mask[i + 1] = 2), (stack[size++] = i + 1);
      if (y > 0 && mask[i - width] === 1) (mask[i - width] = 2), (stack[size++] = i - width);
      if (y < height - 1 && mask[i + width] === 1) (mask[i + width] = 2), (stack[size++] = i + width);
    }

    const component = { minX: left, minY: top, maxX: right, maxY: bottom, pixelCount: pixels };
    if (looksLikeLabel(component, data, width, frameArea)) accepted.push(component);
  }
  return accepted.sort((a, b) => b.pixelCount - a.pixelCount);
}

function looksLikeLabel({ minX, minY, maxX, maxY, pixelCount }, data, width, frameArea) {
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const area = w * h;
  const aspect = Math.max(w, h) / Math.min(w, h);
  if (pixelCount / area <= LABEL_SHAPE.minFill) return false;
  if (area / frameArea < LABEL_SHAPE.area[0] || area / frameArea > LABEL_SHAPE.area[1]) return false;
  if (aspect < LABEL_SHAPE.aspect[0] || aspect > LABEL_SHAPE.aspect[1]) return false;

  let dark = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX, p = (y * width + minX) * 3; x <= maxX; x++, p += 3) {
      if (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2] < LABEL_SHAPE.darkLuma) dark++;
    }
  }
  const darkRatio = dark / area;
  return darkRatio >= LABEL_SHAPE.dark[0] && darkRatio <= LABEL_SHAPE.dark[1];
}

// Tesseract girdisi: gri, kontrast açılmış, verilen genişlikte. Eşikleme (threshold) isteğe bağlıdır;
// Tesseract kendi içinde Otsu ile ikiler, global eşiğin yardımı ölçümle (scripts/ocr-trial.js) karşılaştırılır.
export function prepareForOcr(buffer, { width = 1000, threshold = null } = {}) {
  let image = sharp(buffer).grayscale().normalize().resize({ width, kernel: 'lanczos3' }).sharpen();
  if (threshold != null) image = image.threshold(threshold);
  return image.png().toBuffer();
}
