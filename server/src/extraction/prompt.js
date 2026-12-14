import { DEVICE_TYPES } from '../devices/deviceTypes.js';

// Modelden istenecek alanlar: türetilen alanlar (derivedFrom) istenmez, parsers.js üretir.
export function promptFields(deviceType) {
  return DEVICE_TYPES[deviceType].fields.filter((f) => !f.derivedFrom);
}

// İstem ve cevap şeması cihaz türünün alan tanımlarından üretilir; alan eklemek için yalnızca
// deviceTypes.js değişir. Her değer null olabilir: model okuyamadığı değeri tahmin etmek yerine
// null döndürmelidir. confidence modelin kendi 0–1 değerlendirmesidir, skorun sinyallerinden biridir.
export function buildPrompt(deviceType) {
  const definition = DEVICE_TYPES[deviceType];
  const fields = promptFields(deviceType);

  const fieldLines = fields.map(({ key, label, location, format }) =>
    [`- ${key}: ${label}.`, location, format && `Format: ${format}.`].filter(Boolean).join(' '),
  );

  const text = [
    `This photo was taken in a factory during quality control of a low-voltage switchgear panel.`,
    `It shows: ${definition.label}. Read the following fields from it:`,
    '',
    ...fieldLines,
    '',
    'Rules:',
    '- Copy the characters exactly as printed. Do not correct, complete or reformat a value beyond the format above.',
    '- Tell the letter O from the digit 0 and the letter I from the digit 1 by looking at the print, not by guessing.',
    '- One photo usually shows only some of the fields. If a field is not visible, cut off, blurred or you are not sure, return null for its value.',
    '- Never guess a value. A null is corrected by the operator in seconds; a wrong value may be approved by mistake.',
    '- confidence is your own estimate between 0 and 1 that the value is exactly right. Use 0 when the value is null.',
  ].join('\n');

  return { text, schema: responseSchema(fields) };
}

// Gemini responseSchema (OpenAPI alt kümesi).
function responseSchema(fields) {
  const keys = fields.map((f) => f.key);
  return {
    type: 'OBJECT',
    properties: Object.fromEntries(
      keys.map((key) => [
        key,
        {
          type: 'OBJECT',
          properties: {
            value: { type: 'STRING', nullable: true },
            confidence: { type: 'NUMBER' },
          },
          required: ['value', 'confidence'],
          propertyOrdering: ['value', 'confidence'],
        },
      ]),
    ),
    required: keys,
    propertyOrdering: keys,
  };
}
