import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import { config } from '../../src/config.js';
import { DEVICE_TYPES } from '../../src/devices/deviceTypes.js';
import { findCandidates } from '../../src/extraction/match.js';
import { cropWhiteLabel, cropYellowLabel, prepareForOcr } from './preprocess.js';

// Ölçüm aracı, sunucunun kod yolu değil: tesseract.js ile okuma (scripts/ocr-trial.js --engine tesseract).
// Saha fotoğraflarında desene uyan ama yanlış bir ID No okudu; bu yüzden yedek okuyucu olarak da
// bağlanmaz — kendinden emin yanılan bir yedek, hiç yedek olmamasından kötüdür. Sunucunun ikinci
// okuyucusu ocr-service/ (PaddleOCR) üzerinden çalışır (src/extraction/ocrService.js).
// Dil verisi ilk kullanımda indirilir ve server/.cache/tesseract altında saklanır.
const CACHE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.cache/tesseract');

// Tek bir ayar her etikete uymuyor (ölçüm: biri 1000 px'te, diğeri 800 px'te okunuyor); her kesit için
// sayfa bölütleme × eşik × genişlik × yön taranır. PSM 11 seyrek metindir: etiketlerdeki tablo
// çizgileri, kutular ve QR kodu blok bölütlemesini bozar.
const SWEEP = {
  psm: ['6', '11'],
  threshold: [140, null],
  width: [800, 1000, 1500],
  rotation: [0, 90, 180, 270],
};
const TIME_BUDGET_MS = 30_000;
// Kazanan okumanın ikinci geçişi: etiketlerde geçebilecek karakterler (OE/…, Z=…, 3WA…-…).
const WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-= ';

const EMPTY = Object.freeze({
  rawText: null,
  lines: null,
  crop: null,
  rotation: null,
  settings: null,
  whitelistText: null,
  elapsedMs: null,
});

// Tek worker, ilk kullanımda açılır ve yeniden kullanılır. Parametreleri (PSM, whitelist) paylaşıldığı
// için okumalar sıraya girer: eşzamanlı iki yükleme birbirinin ayarını görmesin.
let workerPromise = null;
let queue = Promise.resolve();

function getWorker() {
  workerPromise ??= fs.mkdir(CACHE_DIR, { recursive: true }).then(() => createWorker('eng', 1, { cachePath: CACHE_DIR }));
  // Açılamayan worker bir sonraki okumada yeniden denenir.
  workerPromise.catch(() => {
    workerPromise = null;
  });
  return workerPromise;
}

export async function terminateOcr() {
  const pending = workerPromise;
  workerPromise = null;
  const worker = await pending?.catch(() => null);
  await worker?.terminate();
}

// { rawText, lines: [{ text, confidence }], crop: 'white' | 'yellow' | null, rotation,
//   settings: { psm, threshold, width }, whitelistText, elapsedMs }
// Hiçbir zaman hata fırlatmaz: her başarısızlıkta alanlar null döner, yükleme etkilenmez.
export function readText(filePath, deviceType = 'circuit_breaker') {
  const run = queue.then(() => read(filePath, deviceType));
  queue = run.catch(() => {});
  return run;
}

async function read(filePath, deviceType) {
  const started = performance.now();
  const deadline = started + TIME_BUDGET_MS;
  try {
    const worker = await getWorker();
    const crops = await candidateCrops(filePath);

    let best = null;
    // Etiket türü başına adaylar sırayla denenir; ilk kesitte desen eşleşmesi çıkarsa ikinciye geçilmez.
    for (const group of crops) {
      for (const { crop, buffer } of group) {
        const result = await sweep(worker, buffer, deviceType, deadline);
        if (result && (!best || result.rank > best.rank)) best = { ...result, crop };
        if (result?.matches > 0 || performance.now() > deadline) break;
      }
      if (performance.now() > deadline) break;
    }
    if (!best) return { ...EMPTY, elapsedMs: Math.round(performance.now() - started) };

    let whitelistText = null;
    try {
      await worker.setParameters({ tessedit_pageseg_mode: best.settings.psm, tessedit_char_whitelist: WHITELIST });
      whitelistText = (await worker.recognize(best.image)).data.text;
    } finally {
      await worker.setParameters({ tessedit_char_whitelist: '' });
    }

    return {
      rawText: best.data.text,
      lines: linesOf(best.data),
      crop: best.crop,
      rotation: best.rotation,
      settings: best.settings,
      whitelistText,
      elapsedMs: Math.round(performance.now() - started),
    };
  } catch (err) {
    console.warn(`[ocr] ${err?.message ?? err}`);
    return { ...EMPTY, elapsedMs: Math.round(performance.now() - started) };
  }
}

// [[beyaz kesitler], [sarı kesitler]]; hiç etiket bulunamazsa tüm kare.
async function candidateCrops(filePath) {
  const white = (await cropWhiteLabel(filePath)).map((buffer) => ({ crop: 'white', buffer }));
  const yellow = (await cropYellowLabel(filePath)).map((buffer) => ({ crop: 'yellow', buffer }));
  if (white.length || yellow.length) return [white, yellow].filter((group) => group.length);
  const frame = await sharp(filePath, { limitInputPixels: config.quality.maxInputPixels }).rotate().png().toBuffer();
  return [[{ crop: null, buffer: frame }]];
}

// Bir kesitin tüm ayarlarla okunması; en iyisi rank'e göre. Güven tek başına yanıltıcıdır
// (tablo çizgilerinin anlamsız okuması 90°'de yüksek güven aldı): desene uyan her aday 1000 puan.
async function sweep(worker, buffer, deviceType, deadline) {
  let best = null;
  for (const rotation of SWEEP.rotation) {
    const rotated = await sharp(buffer).rotate(rotation).toBuffer();
    for (const width of SWEEP.width) {
      for (const threshold of SWEEP.threshold) {
        const image = await prepareForOcr(rotated, { width, threshold });
        for (const psm of SWEEP.psm) {
          if (performance.now() > deadline) return best;
          await worker.setParameters({ tessedit_pageseg_mode: psm });
          const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
          const matches = countMatches(data.text, deviceType);
          const rank = matches * 1000 + data.confidence;
          if (!best || rank > best.rank) {
            best = { rank, matches, data, image, rotation, settings: { psm, threshold, width } };
          }
        }
      }
    }
  }
  return best;
}

// Görselden okunan (türetilmemiş) alanların desenleriyle eşleşen aday sayısı.
function countMatches(text, deviceType) {
  return (DEVICE_TYPES[deviceType]?.fields ?? [])
    .filter((field) => field.pattern && !field.derivedFrom)
    .reduce((sum, field) => sum + findCandidates(text, field.key, deviceType).length, 0);
}

function linesOf(page) {
  return (page.blocks ?? [])
    .flatMap((block) => block.paragraphs)
    .flatMap((paragraph) => paragraph.lines)
    .map((line) => ({ text: line.text.trim(), confidence: line.confidence }))
    .filter((line) => line.text);
}
