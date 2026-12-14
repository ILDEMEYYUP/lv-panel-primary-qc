// OCR ölçümü: reference/photos/ altındaki her fotoğrafı OCR hattından geçirir, sonucu CSV'ye yazar ve
// alan bazında isabet oranını basar. Sunucu tarafından import edilmez; skor ağırlıkları (score.js)
// bu ölçüme göre ayarlanır.
//
//   node scripts/ocr-trial.js [çıktı.csv]
//
// Beklenen değerler scripts/ocr-ground-truth.json'dadır: { "<dosya adı>": { "productCode": …, "idNo": … } }.
// Beklenen değeri null olan fotoğraf o alanın oranına girmez (fotoğrafta o alan yok).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findCandidates, fuzzyContains } from '../src/extraction/match.js';
import { readText, terminateOcr } from '../src/extraction/ocr.js';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const photosDir = path.resolve(scriptsDir, '../../reference/photos');
const groundTruthPath = path.join(scriptsDir, 'ocr-ground-truth.json');
const outputPath = path.resolve(process.argv[2] ?? path.join(scriptsDir, 'ocr-trial-results.csv'));
const FIELDS = ['productCode', 'idNo'];

const groundTruth = JSON.parse(await fs.readFile(groundTruthPath, 'utf8'));
const photos = (await fs.readdir(photosDir))
  .filter((name) => /\.(jpe?g|png)$/i.test(name))
  .sort((a, b) => photoNumber(a) - photoNumber(b));

const rows = [];
for (const name of photos) {
  const started = performance.now();
  const result = await readText(path.join(photosDir, name));
  const elapsedMs = Math.round(performance.now() - started);

  const settings = result.settings ? `psm${result.settings.psm} thr${result.settings.threshold ?? 'off'} w${result.settings.width}` : '';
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
await terminateOcr();

// exact: desene uyan aday beklenenle aynı · fuzzy: yalnızca bulanık eşleşme · miss: bulunamadı · '': beklenen yok
function outcomeOf(expected, candidates, text) {
  if (!expected) return '';
  if (candidates.includes(expected)) return 'exact';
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

console.log(`\n${rows.length} photos → ${outputPath}\n`);
for (const field of FIELDS) {
  const scored = rows.filter((r) => r[field].expected);
  const exact = scored.filter((r) => r[field].outcome === 'exact').length;
  const fuzzy = scored.filter((r) => r[field].outcome === 'fuzzy').length;
  const withCandidate = rows.filter((r) => r[field].candidates.length > 0).length;
  const wrongCandidate = scored.filter((r) => r[field].candidates.length > 0 && !r[field].candidates.includes(r[field].expected)).length;
  console.log(
    `${field.padEnd(12)} expected in ${scored.length}: exact ${rate(exact, scored.length)}, ` +
      `exact+fuzzy ${rate(exact + fuzzy, scored.length)}, wrong candidate ${wrongCandidate} · ` +
      `any candidate in ${withCandidate}/${rows.length} photos`,
  );
}
const crops = Object.entries(Object.groupBy(rows, (r) => r.crop)).map(([crop, list]) => `${crop} ${list.length}`);
const times = rows.map((r) => r.elapsedMs).sort((a, b) => a - b);
console.log(`crop: ${crops.join(', ')} · time median ${times[Math.floor(times.length / 2)]} ms, max ${times.at(-1)} ms`);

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
