import { DEVICE_TYPES } from '../devices/deviceTypes.js';
import { findKnownValues } from '../repositories/catalogueRepository.js';
import { imageFilePath } from '../services/imageStore.js';
import { normalizeValue, parseYellowLabel } from './parsers.js';
import { prepareForVision } from './preprocess.js';
import { buildPrompt } from './prompt.js';
import { isLowQuality, scoreField } from './score.js';
import { readFields, VisionError } from './vision.js';

// Modelden istenmeyip okunan başka bir alandan üretilen alanlar (deviceTypes.js: derivedFrom).
const DERIVERS = {
  tag: (source) => parseYellowLabel(source).tag,
  designation: (source) => parseYellowLabel(source).designation,
};

// Yüklenen görselin alanlarını okur ve skorlar. Hiçbir zaman hata fırlatmaz: okuma başarısız olsa da
// yükleme başarılıdır; sebep döner, operatör değerleri elle girer.
//   { status: 'extracted', fields }   — her alan için value / confidence / score / note
//   { status: 'not_supported' }       — bu tür okunmuyor (deviceTypes.js: extract)
//   { status: 'failed', error }       — { code, message }
export async function extractImage({ deviceType, orderNo, panelNo, quality, originalPath }) {
  const definition = DEVICE_TYPES[deviceType];
  if (!definition.extract) return { status: 'not_supported' };

  try {
    const image = await prepareForVision(imageFilePath(originalPath));
    const { text, schema } = buildPrompt(deviceType);
    const answer = await readFields({ image, prompt: text, schema });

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

    const values = Object.fromEntries(Object.entries(read).map(([key, r]) => [key, r.value]));
    const known = await findKnownValues({ deviceType, orderNo, panelNo, read: values });
    const lowQuality = isLowQuality(quality);

    const fields = definition.fields.map((field) => ({
      key: field.key,
      ...read[field.key],
      ...scoreField({ definition: field, ...read[field.key], known: known[field.key], lowQuality }),
    }));
    return { status: 'extracted', fields };
  } catch (err) {
    if (err instanceof VisionError) {
      console.warn(`[extraction] ${err.code}: ${err.message}`);
      return { status: 'failed', error: { code: err.code, message: err.message } };
    }
    console.error('[extraction]', err);
    return { status: 'failed', error: { code: 'EXTRACTION_FAILED', message: 'The image could not be read.' } };
  }
}

function toConfidence(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
}
