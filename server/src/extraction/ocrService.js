import { config } from '../config.js';

// ocr-service/ (Python, PaddleOCR) ile konuşan tek dosya. Servis metin bölgesini kendisi bulur ve
// yönü düzeltir; görsel modele giden görüntü (preprocess.js: prepareForVision) aynen gönderilir.
// Alan eşleştirmesi burada değil, match.js'tedir.

export function isOcrConfigured() {
  return Boolean(config.ocr.url);
}

// image: { buffer, mimeType }.
// { rawText, lines: [{ text, confidence, box }], elapsedMs } ya da okunamadıysa { rawText: null, lines: null, error }.
// Hiçbir zaman hata fırlatmaz: OCR yalnızca doğrulayıcıdır, yokluğu yüklemeyi etkilemez.
export async function readTextFromService(image) {
  const { url, timeoutMs } = config.ocr;
  if (!url) return unread('OCR_NOT_CONFIGURED');

  try {
    const form = new FormData();
    form.append('image', new Blob([image.buffer], { type: image.mimeType }), 'image.jpg');
    const res = await fetch(`${url}/ocr`, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return unread('OCR_REQUEST_FAILED', `The OCR service returned ${res.status}.`);

    const { lines, elapsedMs } = await res.json();
    if (!Array.isArray(lines)) return unread('OCR_INVALID_RESPONSE');
    return { rawText: lines.map((line) => line.text).join('\n'), lines, elapsedMs };
  } catch (err) {
    if (err?.name === 'TimeoutError') return unread('OCR_TIMEOUT', `The OCR service did not answer within ${timeoutMs} ms.`);
    return unread('OCR_REQUEST_FAILED', err?.message);
  }
}

function unread(code, message = code) {
  console.warn(`[ocr] ${code}: ${message}`);
  return { rawText: null, lines: null, error: { code, message } };
}
