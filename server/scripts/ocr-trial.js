// OCR ölçümü: reference/photos/ altındaki her fotoğrafı OCR hattından geçirir, sonucu CSV'ye yazar ve
// alan bazında isabet oranını basar. Sunucu tarafından import edilmez; skor ağırlıkları (score.js)
// bu ölçüme göre ayarlanır.
//
//   node scripts/ocr-trial.js [--engine service|tesseract] [çıktı.csv]
//
// service (varsayılan): ocr-service/ (PaddleOCR), OCR_URL ya da http://localhost:8001 adresinde çalışıyor olmalı.
// tesseract: scripts/tesseract/ (tesseract.js), karşılaştırma için.
//
// Beklenen değerler scripts/ocr-ground-truth.json'dadır (git dışında, gerçek ID numaraları içerir):
// { "<dosya adı>": { "productCode": …, "idNo": …, "yellowLabel": …, "ratedCurrent": … } }. Her fotoğrafta yalnızca
// karede görünen alanlar doludur; null "bu karede yok" demektir, ıskalama sayılmaz ve oranlara girmez.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findCandidates, fuzzyContains, sameValue } from '../src/extraction/match.js';

const args = process.argv.slice(2);
const engineIndex = args.indexOf('--engine');
const engine = engineIndex >= 0 ? args.splice(engineIndex, 2)[1] : 'service';
if (!['service', 'tesseract'].includes(engine)) throw new Error(`Unknown engine: ${engine}`);
// config.js ortam değişkenlerini yüklenirken okur; adres modüllerden önce atanır.
process.env.OCR_URL ||= 'http://localhost:8001';
const { readText, terminateOcr } = await import('./tesseract/ocr.js');
const { readDeviceText } = await import('../src/extraction/ocrService.js');
const { prepareForVision } = await import('../src/extraction/preprocess.js');
// Servis, yükleme akışındaki gibi görsel modele giden görüntüyü alır.
const read = engine === 'service' ? async (file) => readDeviceText('circuit_breaker', await prepareForVision(file)) : readText;

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const photosDir = path.resolve(scriptsDir, '../../reference/photos');
const groundTruthPath = path.join(scriptsDir, 'ocr-ground-truth.json');
const outputPath = path.resolve(args[0] ?? path.join(scriptsDir, `ocr-trial-results${engine === 'service' ? '' : `-${engine}`}.csv`));
const FIELDS = ['productCode', 'idNo', 'yellowLabel', 'ratedCurrent'];
// Ortalamanın içinde kaybolmasın diye ayrıca raporlanan zor kareler.
const HARD_FRAMES = { 8: 'etiket karede çok küçük', 9: '90° dönük', 16: 'bulanık' };

const groundTruth = JSON.parse(await fs.readFile(groundTruthPath, 'utf8'));
const photos = (await fs.readdir(photosDir))
  .filter((name) => /\.(jpe?g|png)$/i.test(name))
  .sort((a, b) => photoNumber(a) - photoNumber(b));

const rows = [];
for (const name of photos) {
  const started = performance.now();
  const result = await read(path.join(photosDir, name));
  const elapsedMs = Math.round(performance.now() - started);

  const settings = result.settings
    ? `psm${result.settings.psm} thr${result.settings.threshold ?? 'off'} w${result.settings.width}`
    : result.textlineOrientation ? 'textline-orientation' : '';
  const row = { name, crop: result.crop ?? 'none', rotation: result.rotation ?? '', settings, elapsedMs, rawText: result.rawText ?? '' };
  for (const field of FIELDS) {
    // Alan hem ham metinde hem whitelist'li ikinci okumada aranır.
    const text = [result.rawText, result.whitelistText].filter(Boolean).join('\n');
    const expected = groundTruth[name]?.[field] ?? null;
    const candidates = findCandidates(text, field);
    row[field] = { expected, candidates, outcome: outcomeOf(expected, candidates, text) };
  }
  rows.push(row);
  console.log(
    `${name}  crop=${row.crop} rot=${row.rotation} ${settings} ${elapsedMs} ms  ` +
      FIELDS.map((f) => `${f}=${row[f].outcome || '-'} [${row[f].candidates.join(' ')}]`).join('  '),
  );
}
if (engine === 'tesseract') await terminateOcr();

// exact: desene uyan aday beklenenle aynı · wrong: desene uyan aday var ama hiçbiri beklenen değil (skorda
// "OCR farklı okudu" olurdu) · fuzzy: desene uyan aday yok, yalnızca bulanık eşleşme · miss: bulunamadı ·
// '': beklenen yok (oranlara girmez).
function outcomeOf(expected, candidates, text) {
  if (!expected) return '';
  if (candidates.some((value) => sameValue(value, expected))) return 'exact';
  if (candidates.length > 0) return 'wrong';
  return fuzzyContains(text, expected) ? 'fuzzy' : 'miss';
}

const csvHeader = [
  'file', 'crop', 'rotation', 'settings', 'elapsed_ms',
  ...FIELDS.flatMap((f) => [`${f}_expected`, `${f}_found`, `${f}_candidates`]),
  'raw_text',
];
const csvRows = rows.map((r) => [
  r.name, r.crop, r.rotation, r.settings, r.elapsedMs,
  ...FIELDS.flatMap((f) => [r[f].expected ?? '', r[f].outcome, r[f].candidates.join(' ')]),
  r.rawText.slice(0, 300),
]);
await fs.writeFile(outputPath, [csvHeader, ...csvRows].map((cols) => cols.map(csvCell).join(',')).join('\n') + '\n');

console.log(`\n${engine}: ${rows.length} photos → ${outputPath}\n`);

// Sunuma konabilecek tablolar (Markdown). Değer içermez, yalnızca sayılar.
const count = (list, field, outcome) => list.filter((r) => r[field].outcome === outcome).length;
console.log('| Alan | Beklenen | Birebir | Yalnız bulanık | Yanlış ama desene uygun | Bulunamadı |');
console.log('|---|---|---|---|---|---|');
for (const field of FIELDS) {
  const scored = rows.filter((r) => r[field].expected);
  console.log(
    `| ${field} | ${scored.length} | ${rate(count(scored, field, 'exact'), scored.length)} | ${count(scored, field, 'fuzzy')} | ` +
      `${count(scored, field, 'wrong')} | ${count(scored, field, 'miss')} |`,
  );
}

const times = rows.map((r) => r.elapsedMs).sort((a, b) => a - b);
console.log(`\nSüre: ortanca ${times[Math.floor(times.length / 2)]} ms, en çok ${times.at(-1)} ms (${rows.length} fotoğraf)\n`);

console.log(`| Zor kare | Durum | ${FIELDS.join(' | ')} | Süre |`);
console.log(`|---|---|${FIELDS.map(() => '---').join('|')}|---|`);
for (const [number, why] of Object.entries(HARD_FRAMES)) {
  const row = rows.find((r) => photoNumber(r.name) === Number(number));
  if (!row) continue;
  const cells = FIELDS.map((field) => row[field].outcome || '—');
  console.log(`| (${number}) | ${why} | ${cells.join(' | ')} | ${row.elapsedMs} ms |`);
}

function rate(hits, total) {
  return total ? `${hits}/${total} (${Math.round((hits / total) * 100)}%)` : 'n/a';
}

function csvCell(value) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function photoNumber(name) {
  return Number(name.match(/\((\d+)\)/)?.[1] ?? 0);
}
