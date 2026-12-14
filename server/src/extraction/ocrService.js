import { config } from '../config.js';
import { DEVICE_TYPES } from '../devices/deviceTypes.js';
import { findCandidates } from './match.js';

// ocr-service/ (Python, PaddleOCR) ile konuşan tek dosya. Servis metin bölgesini kendisi bulur ve
// yönü düzeltir; görsel modele giden görüntü (preprocess.js: prepareForVision) aynen gönderilir.
// Alan eşleştirmesi burada değil, match.js'tedir.

export function isOcrConfigured() {
  return Boolean(config.ocr.url);
}

// image: { buffer, mimeType }.
// { rawText, lines: [{ text, confidence, box }], elapsedMs } ya da okunamadıysa { rawText: null, lines: null, error }.
// Hiçbir zaman hata fırlatmaz: OCR yalnızca doğrulayıcıdır, yokluğu yüklemeyi etkilemez.
// options.textlineOrientation: satır yönü sınıflandırıcısı bu okumada açık (servis varsayılanı kapalı).
export async function readTextFromService(image, { textlineOrientation = false } = {}) {
  const { url, timeoutMs } = config.ocr;
  if (!url) return unread('OCR_NOT_CONFIGURED');

  try {
    const form = new FormData();
    form.append('image', new Blob([image.buffer], { type: image.mimeType }), 'image.jpg');
    const endpoint = `${url}/ocr${textlineOrientation ? '?textline_orientation=true' : ''}`;
    const res = await fetch(endpoint, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return unread('OCR_REQUEST_FAILED', `The OCR service returned ${res.status}.`);

    const { lines, elapsedMs } = await res.json();
    if (!Array.isArray(lines)) return unread('OCR_INVALID_RESPONSE');
    return { rawText: lines.map((line) => line.text).join('\n'), lines, elapsedMs };
  } catch (err) {
    if (err?.name === 'TimeoutError') return unread('OCR_TIMEOUT', `The OCR service did not answer within ${timeoutMs} ms.`);
    return unread('OCR_REQUEST_FAILED', err?.message);
  }
}

// Cihaz türü için okuma. Satır yönü sınıflandırıcısı önce kapalıdır: açıkken kısa satırları (plakadaki
// "ID-No.") ters çeviriyor. Bu okumada OCR'nin karşılaştırdığı alanların (deviceTypes.js: ocr) hiçbirine
// desene uyan aday çıkmazsa — ters duran bir etiket böyle görünür — resim sınıflandırıcı açık bir kez daha
// okunur ve o okuma kullanılır. İkinci okuma da bir şey bulamazsa ilki döner. Ölçüm: scripts/ocr-measurement.md.
export async function readDeviceText(deviceType, image) {
  const first = await readTextFromService(image);
  if (first.rawText == null || hasCandidate(deviceType, first.rawText)) return first;

  const second = await readTextFromService(image, { textlineOrientation: true });
  return second.rawText != null && hasCandidate(deviceType, second.rawText)
    ? { ...second, textlineOrientation: true }
    : first;
}

function hasCandidate(deviceType, text) {
  return DEVICE_TYPES[deviceType].fields
    .filter((field) => field.ocr)
    .some((field) => findCandidates(text, field.key, deviceType).length > 0);
}

function unread(code, message = code) {
  console.warn(`[ocr] ${code}: ${message}`);
  return { rawText: null, lines: null, error: { code, message } };
}
