import { config } from '../config.js';
import { findCandidates, fuzzyFind, sameValue } from './match.js';

// Skor birden fazla bağımsız sinyalin toplamıdır. İkinci okuyucu (OCR, ocr-service/) görsel modelden
// bağımsız okur; yalnızca deviceTypes.js'te ocr: true olan alanlarda sinyal verir.
export const SIGNALS = Object.freeze({
  format: 60, // değer alanın deseniyle eşleşiyor (deviceTypes.js)
  confident: 25, // modelin kendi güveni CONFIDENT_ABOVE'un üstünde
  catalogue: 15, // değer veritabanında kayıtlı bir değerle aynı (PL / önceki onaylar)
  lowQuality: -15, // fotoğraf kabul edildi ama parlaklık/netlik sınırda
  ocrAgrees: 30, // OCR aynı değeri okudu (uzunluğa göre ölçeklenen bulanık eşleşme)
});
// OCR desene uyan başka bir değer okuduysa skor bunu geçemez (kırmızı/sarı sınırı); görsel model
// okuyamadıysa ve OCR tek bir aday bulduysa değer öneri olarak bu skorla doldurulur.
export const OCR_DISAGREES_CAP = 45;
export const OCR_ONLY_SCORE = 40;
// The UI shows ≥80 as success. A field that carries a caution note stays below it, so a green score never
// sits above a warning.
export const NOTED_CAP = 79;
const CONFIDENT_ABOVE = 0.8;

// Bir alan için OCR'nin söylediği: agrees (görsel modelle aynı), disagrees (desene uyan farklı değer),
// suggestion (görsel model boşken tek aday) ya da none. ocrValue denetim için saklanır.
// ocrText null ise (OCR yapılandırılmamış ya da başarısız) sonuç her zaman none'dır: OCR'nin
// okuyamaması hiçbir zaman ceza değildir.
export function compareWithOcr({ definition, deviceType, value, ocrText }) {
  if (!ocrText || !definition.ocr) return { verdict: 'none', ocrValue: null };
  const candidates = findCandidates(ocrText, definition.key, deviceType);

  if (value == null) {
    return candidates.length === 1 ? { verdict: 'suggestion', ocrValue: candidates[0] } : { verdict: 'none', ocrValue: null };
  }
  const same = candidates.find((candidate) => sameValue(candidate, value));
  if (same) return { verdict: 'agrees', ocrValue: same };
  // Desene uyan ama farklı bir okuma, bulanık eşleşmeden önce gelir: OE/…143 ile OE/…148 uyuşma sayılmaz.
  if (candidates.length > 0) return { verdict: 'disagrees', ocrValue: candidates[0] };
  const near = fuzzyFind(ocrText, value);
  return near ? { verdict: 'agrees', ocrValue: near } : { verdict: 'none', ocrValue: null };
}

// Okunan değerin 0–100 skoru ve operatöre gösterilecek tek satırlık not (en önemli sebep).
// known: bu alan için kayıtlı değerler (Set) ya da katalog yoksa undefined. Katalog yalnızca olumlu sinyaldir:
// kayıtlı değerle eşleşme puan katar, eşleşmemek uyarı değildir (yeni bir cihazın ID No'su zaten kayıtlı olamaz).
// ocr: compareWithOcr sonucu (verilmezse OCR yok sayılır).
export function scoreField({ definition, value, confidence, known, lowQuality, ocr = { verdict: 'none' } }) {
  if (value == null) return { score: 0, note: 'Fotoğrafta okunamadı — değeri elle gir' };

  const formatOk = !definition.pattern || new RegExp(definition.pattern).test(value);
  const confident = typeof confidence === 'number' && confidence > CONFIDENT_ABOVE;
  const inCatalogue = !!known?.has(value);
  const ocrAgrees = ocr.verdict === 'agrees';
  const ocrDisagrees = ocr.verdict === 'disagrees';

  let score = 0;
  if (formatOk && definition.pattern) score += SIGNALS.format;
  if (confident) score += SIGNALS.confident;
  if (inCatalogue) score += SIGNALS.catalogue;
  if (lowQuality) score += SIGNALS.lowQuality;
  if (ocrAgrees) score += SIGNALS.ocrAgrees;
  if (ocrDisagrees) score = Math.min(score, OCR_DISAGREES_CAP);
  score = Math.min(100, Math.max(0, score));

  // OCR'nin bağımsız onayı, modelin kendi şüphesini ve sınırdaki fotoğraf kalitesini karşılar.
  let note = null;
  if (!formatOk) note = `Format beklenen desene uymuyor: ${definition.hint ?? definition.format}`;
  else if (ocrDisagrees) note = `OCR farklı okudu: ${value} / ${ocr.ocrValue}`;
  else if (!confident && !ocrAgrees) note = 'Model emin değil — değeri fotoğrafla karşılaştır';
  else if (lowQuality && !ocrAgrees) note = 'Fotoğraf kalitesi sınırda — değeri fotoğrafla karşılaştır';
  return { score: note ? Math.min(score, NOTED_CAP) : score, note };
}

// Görsel model okuyamadı, OCR desene uyan tek bir değer buldu: öneri olarak doldurulur, operatör doğrular.
export function ocrSuggestion() {
  return { score: OCR_ONLY_SCORE, note: 'Yalnızca OCR okudu — doğrula' };
}

// Kalite kontrolünden geçmiş ama okumayı zorlaştırabilecek fotoğraf.
export function isLowQuality({ brightness, sharpness }) {
  const q = config.quality;
  return brightness < q.lowBrightness || brightness > q.highBrightness || sharpness < q.lowSharpness;
}
