import { config } from '../config.js';

// Skor birden fazla bağımsız sinyalin toplamıdır; ikinci bir okuyucu (ör. OCR) eklenince
// "iki okuma aynı" yeni bir sinyal olarak buraya girer.
export const SIGNALS = Object.freeze({
  format: 60, // değer alanın deseniyle eşleşiyor (deviceTypes.js)
  confident: 25, // modelin kendi güveni CONFIDENT_ABOVE'un üstünde
  catalogue: 15, // değer veritabanında kayıtlı bir değerle aynı (PL / önceki onaylar)
  lowQuality: -15, // fotoğraf kabul edildi ama parlaklık/netlik sınırda
});
const CONFIDENT_ABOVE = 0.8;

// Okunan değerin 0–100 skoru ve operatöre gösterilecek tek satırlık not (en önemli sebep).
// known: bu alan için kayıtlı değerler (Set) ya da katalog yoksa undefined.
export function scoreField({ definition, value, confidence, known, lowQuality }) {
  if (value == null) return { score: 0, note: 'Fotoğrafta okunamadı — değeri elle gir' };

  const formatOk = !definition.pattern || new RegExp(definition.pattern).test(value);
  const confident = typeof confidence === 'number' && confidence > CONFIDENT_ABOVE;
  const inCatalogue = !!known?.has(value);

  let score = 0;
  if (formatOk && definition.pattern) score += SIGNALS.format;
  if (confident) score += SIGNALS.confident;
  if (inCatalogue) score += SIGNALS.catalogue;
  if (lowQuality) score += SIGNALS.lowQuality;
  score = Math.min(100, Math.max(0, score));

  let note = null;
  if (!formatOk) note = `Format beklenen desene uymuyor: ${definition.hint ?? definition.format}`;
  else if (!confident) note = 'Model emin değil — değeri fotoğrafla karşılaştır';
  else if (lowQuality) note = 'Fotoğraf kalitesi sınırda — değeri fotoğrafla karşılaştır';
  else if (known && !inCatalogue) note = 'Kayıtlı değerlerle eşleşmiyor — değeri doğrula';
  return { score, note };
}

// Kalite kontrolünden geçmiş ama okumayı zorlaştırabilecek fotoğraf.
export function isLowQuality({ brightness, sharpness }) {
  const q = config.quality;
  return brightness < q.lowBrightness || brightness > q.highBrightness || sharpness < q.lowSharpness;
}
