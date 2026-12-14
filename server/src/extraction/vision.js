import { config } from '../config.js';

// Görsel modelle konuşan tek dosya (Gemini REST, SDK yok). Sağlayıcı değişirse yalnızca bu dosya
// değişir: girdi görsel + istem + cevap şeması, çıktı şemaya uyan nesne.
export class VisionError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export async function readFields({ image, prompt, schema }) {
  const { apiKey, model, baseUrl, timeoutMs } = config.gemini;
  if (!apiKey || !model) {
    throw new VisionError('VISION_NOT_CONFIGURED', 'GEMINI_API_KEY and GEMINI_MODEL must be set.');
  }

  let res;
  try {
    res = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ inlineData: { mimeType: image.mimeType, data: image.buffer.toString('base64') } }, { text: prompt }],
          },
        ],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') {
      throw new VisionError('VISION_TIMEOUT', `The vision model did not answer within ${timeoutMs} ms.`);
    }
    throw new VisionError('VISION_REQUEST_FAILED', `The vision model could not be reached: ${err.message}`);
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = body?.error?.message ?? res.statusText;
    throw new VisionError('VISION_REQUEST_FAILED', `The vision model returned ${res.status}: ${detail}`);
  }

  const candidate = body?.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('');
  if (!text) {
    const reason = body?.promptFeedback?.blockReason ?? candidate?.finishReason ?? 'no content';
    throw new VisionError('VISION_INVALID_RESPONSE', `The vision model returned no result (${reason}).`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new VisionError('VISION_INVALID_RESPONSE', 'The vision model returned malformed JSON.');
  }
}
