import { distance } from 'fastest-levenshtein';
import { DEVICE_TYPES } from '../devices/deviceTypes.js';

// OCR metnini görsel modelin değeriyle karşılaştırmak için. Boşluk her iki tarafta da yok sayılır:
// OCR "1000 A", "OE/ 261006500143" ya da iki satırlı sarı etiket döndürebilir, değer yine aynıdır.
const CONFUSABLE = { O: '0', I: '1', S: '5', B: '8' };
// Ardışık en fazla bu kadar kelime tek değer olarak birleştirilir (sarı etiket 2, opsiyonlar 5–6 kelime).
const MAX_WINDOW = 6;

export function compact(value) {
  return String(value).replace(/\s+/g, '');
}

// Bulanık karşılaştırma için: büyük harf, boşluk ve tire yok, OCR'nin karıştırdığı harf/rakamlar aynı.
export function normalize(value) {
  return compact(value)
    .toUpperCase()
    .replace(/-/g, '')
    .replace(/[OISB]/g, (c) => CONFUSABLE[c]);
}

// İzin verilen düzenleme uzaklığı değerin (boşluksuz) uzunluğuyla büyür: 18 karakterlik MLFB 2, "5000A" 0.
// Sabit bir sınır kısa değerlerde farklı okumayı (5000A / 1000A, uzaklık 1) uyuşma sayardı.
export function maxDistance(value) {
  return Math.max(0, Math.floor(compact(value).length / 8));
}

// Metinde değere en fazla maxDistance(value) uzaklıkta olan ardışık kelimeler (boşluksuz) ya da null.
export function fuzzyFind(text, value) {
  if (!text || !value) return null;
  const tokens = text.split(/\s+/).filter(Boolean);
  const target = normalize(value);
  const allowed = maxDistance(value);
  for (let i = 0; i < tokens.length; i++) {
    for (let width = 1; width <= MAX_WINDOW && i + width <= tokens.length; width++) {
      const window = tokens.slice(i, i + width).join('');
      if (distance(normalize(window), target) <= allowed) return window;
    }
  }
  return null;
}

export function fuzzyContains(text, value) {
  return fuzzyFind(text, value) !== null;
}

// Metinde alanın deseniyle (deviceTypes.js) eşleşen, tekrarsız değerler (boşluksuz). Desen ^…$ ile tamamın
// eşleşmesini ister; aranırken çapalar yerine harf/rakam sınırı kullanılır ve desendeki boşluklar kaldırılır.
// Her konumda en uzun kelime dizisi alınır: "Z D80 F40" içinden ayrıca "Z D80" aday çıkmaz.
export function findCandidates(text, fieldKey, deviceType = 'circuit_breaker') {
  const field = DEVICE_TYPES[deviceType]?.fields.find((f) => f.key === fieldKey);
  if (!text || !field?.pattern) return [];
  const source = field.pattern.replace(/^\^/, '').replace(/\$$/, '').replaceAll(' ', '');
  const regex = new RegExp(`(?<![A-Za-z0-9])(?:${source})(?![A-Za-z0-9])`, 'g');

  const tokens = text.split(/\s+/).filter(Boolean);
  const found = new Set();
  for (let i = 0; i < tokens.length; ) {
    let width = Math.min(MAX_WINDOW, tokens.length - i);
    let matches = null;
    for (; width > 0; width--) {
      matches = tokens.slice(i, i + width).join('').match(regex);
      if (matches) break;
    }
    if (!matches) {
      i++;
      continue;
    }
    matches.forEach((value) => found.add(value));
    i += width;
  }
  return [...found];
}

// Okunan iki değer boşluklar dışında aynı mı.
export function sameValue(a, b) {
  return a != null && b != null && compact(a) === compact(b);
}
