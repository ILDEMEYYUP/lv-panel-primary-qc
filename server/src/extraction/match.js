import { distance } from 'fastest-levenshtein';
import { DEVICE_TYPES } from '../devices/deviceTypes.js';

// OCR metnini görsel modelin değeriyle karşılaştırmak için. OCR'nin sık karıştırdığı harf/rakam
// çiftleri aynı sayılır; boşluk ve tire yok sayılır.
const CONFUSABLE = { O: '0', I: '1', S: '5', B: '8' };

// İzin verilen düzenleme uzaklığı değerin uzunluğuyla büyür: 18 karakterlik MLFB 2, "5000A" 0.
// Sabit bir sınır kısa değerlerde farklı okumayı (5000A / 1000A, uzaklık 1) uyuşma sayardı.
export function maxDistance(value) {
  return Math.max(0, Math.floor(value.length / 8));
}

export function normalize(value) {
  return String(value)
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[OISB]/g, (c) => CONFUSABLE[c]);
}

// Metnin kelimelerinden biri (değer birden fazla kelimeyse ardışık kelimeler) değere en fazla
// maxDistance(value) düzenleme uzaklığındaysa true.
export function fuzzyContains(text, value) {
  if (!text || !value) return false;
  const tokens = text.split(/\s+/).filter(Boolean);
  const width = value.trim().split(/\s+/).length;
  const target = normalize(value);
  const allowed = maxDistance(value);
  for (let i = 0; i + width <= tokens.length; i++) {
    if (distance(normalize(tokens.slice(i, i + width).join(' ')), target) <= allowed) return true;
  }
  return false;
}

// Metinde alanın deseniyle (deviceTypes.js) eşleşen, tekrarsız değerler. Desen ^…$ ile tamamın
// eşleşmesini ister; metin içinde aranırken çapalar yerine harf/rakam sınırı kullanılır.
export function findCandidates(text, fieldKey, deviceType = 'circuit_breaker') {
  const field = DEVICE_TYPES[deviceType]?.fields.find((f) => f.key === fieldKey);
  if (!text || !field?.pattern) return [];
  const source = field.pattern.replace(/^\^/, '').replace(/\$$/, '');
  const regex = new RegExp(`(?<![A-Za-z0-9])(?:${source})(?![A-Za-z0-9])`, 'g');
  return [...new Set(text.match(regex) ?? [])];
}
