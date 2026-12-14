import { DEVICE_TYPES } from '../devices/deviceTypes.js';
import { findKnownValues } from '../repositories/catalogueRepository.js';
import { imageFilePath } from '../services/imageStore.js';
import { isOcrConfigured, readDeviceText } from './ocrService.js';
import { normalizeValue, parseYellowLabel } from './parsers.js';
import { prepareForVision } from './preprocess.js';
import { buildPrompt } from './prompt.js';
import { compareWithOcr, isLowQuality, ocrSuggestion, scoreField } from './score.js';
import { readFields, VisionError } from './vision.js';

// Modelden istenmeyip okunan başka bir alandan üretilen alanlar (deviceTypes.js: derivedFrom).
const DERIVERS = {
  tag: (source) => parseYellowLabel(source).tag,
  designation: (source) => parseYellowLabel(source).designation,
};

// Yüklenen görselin alanlarını okur ve skorlar. Görsel model ve OCR paralel okur (Promise.allSettled):
// biri başarısız olsa diğerinin sonucu kullanılır. Hiçbir zaman hata fırlatmaz: okuma başarısız olsa da
// yükleme başarılıdır; sebep döner, operatör değerleri elle girer.
//   { status: 'extracted', fields, error? } — her alan için value / confidence / score / note / ocrValue;
//                                             görsel model başarısız ama OCR öneri bulduysa error onu söyler
//   { status: 'not_supported' }              — bu tür okunmuyor (deviceTypes.js: extract)
//   { status: 'failed', error }              — { code, message }
// OCR yapılandırılmamışsa (OCR_URL yok) davranış yalnızca görsel modelle olan davranıştır.
export async function extractImage({ deviceType, orderNo, panelNo, quality, originalPath }) {
  const definition = DEVICE_TYPES[deviceType];
  if (!definition.extract) return { status: 'not_supported' };

  try {
    const image = await prepareForVision(imageFilePath(originalPath));
    const [vision, ocr] = await Promise.allSettled([
      readVision(deviceType, image),
      isOcrConfigured() ? readDeviceText(deviceType, image) : Promise.resolve(null),
    ]);
    const answer = vision.status === 'fulfilled' ? vision.value : null;
    const ocrText = ocr.status === 'fulfilled' ? (ocr.value?.rawText ?? null) : null;
    const visionError = vision.status === 'rejected' ? visionErrorOf(vision.reason) : null;

    const read = readValues(definition, answer);
    const comparisons = Object.fromEntries(
      definition.fields.map((field) => [
        field.key,
        compareWithOcr({ definition: field, deviceType, value: read[field.key].value, ocrText }),
      ]),
    );
    // Görsel model okuyamadı ve OCR tek aday buldu: değer öneri olarak girer.
    for (const [key, { verdict, ocrValue }] of Object.entries(comparisons)) {
      if (verdict === 'suggestion') read[key] = { value: ocrValue, confidence: null, suggested: true };
    }
    if (visionError && !Object.values(read).some((r) => r.suggested)) {
      return { status: 'failed', error: visionError };
    }

    const values = Object.fromEntries(Object.entries(read).map(([key, r]) => [key, r.value]));
    const known = await findKnownValues({ deviceType, orderNo, panelNo, read: values });
    const lowQuality = isLowQuality(quality);

    const fields = definition.fields.map((field) => {
      const { value, confidence, suggested } = read[field.key];
      const ocrComparison = comparisons[field.key];
      const scored = suggested
        ? ocrSuggestion()
        : scoreField({ definition: field, value, confidence, known: known[field.key], lowQuality, ocr: ocrComparison });
      return { key: field.key, value, confidence, ...scored, ocrValue: ocrComparison.ocrValue };
    });
    return visionError ? { status: 'extracted', fields, error: visionError } : { status: 'extracted', fields };
  } catch (err) {
    console.error('[extraction]', err);
    return { status: 'failed', error: { code: 'EXTRACTION_FAILED', message: 'The image could not be read.' } };
  }
}

async function readVision(deviceType, image) {
  const { text, schema } = buildPrompt(deviceType);
  return readFields({ image, prompt: text, schema });
}

function visionErrorOf(err) {
  if (err instanceof VisionError) {
    console.warn(`[extraction] ${err.code}: ${err.message}`);
    return { code: err.code, message: err.message };
  }
  console.error('[extraction]', err);
  return { code: 'EXTRACTION_FAILED', message: 'The image could not be read.' };
}

// Modelin cevabından alan değerleri; cevap yoksa (görsel model başarısız) hepsi null.
function readValues(definition, answer) {
  const read = {};
  for (const field of definition.fields) {
    if (field.derivedFrom) continue;
    const entry = answer?.[field.key];
    const value = normalizeValue(field.key, entry?.value);
    read[field.key] = { value, confidence: value == null ? null : toConfidence(entry?.confidence) };
  }
  for (const field of definition.fields.filter((f) => f.derivedFrom)) {
    const source = read[field.derivedFrom];
    const value = source.value == null ? null : (DERIVERS[field.key]?.(source.value) ?? null);
    read[field.key] = { value, confidence: value == null ? null : source.confidence };
  }
  return read;
}

function toConfidence(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
}
