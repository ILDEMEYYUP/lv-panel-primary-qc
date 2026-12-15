import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';

// Görsel model sahte bir HTTP sunucusudur; testler gerçek API'ye gitmez.
let respond = (req, res) => res.writeHead(500).end();
const stub = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    req.body = body ? JSON.parse(body) : null;
    respond(req, res);
  });
});
await new Promise((resolve) => stub.listen(0, resolve));
process.env.GEMINI_BASE_URL = `http://localhost:${stub.address().port}/v1beta`;
process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_MODEL = 'test-model';
process.env.GEMINI_TIMEOUT_MS = '300';

const { config } = await import('../src/config.js');
const { DEVICE_TYPES } = await import('../src/devices/deviceTypes.js');
const { normalizeValue, parseYellowLabel } = await import('../src/extraction/parsers.js');
const { buildPrompt, promptFields } = await import('../src/extraction/prompt.js');
const { OCR_DISAGREES_CAP, SIGNALS, compareWithOcr, isLowQuality, ocrSuggestion, scoreField } = await import('../src/extraction/score.js');
const { readFields } = await import('../src/extraction/vision.js');
const { findCandidates, fuzzyContains, fuzzyFind, maxDistance, normalize, sameValue } = await import('../src/extraction/match.js');

after(() => {
  stub.closeAllConnections();
  stub.close();
});

const field = (type, key) => DEVICE_TYPES[type].fields.find((f) => f.key === key);

describe('parseYellowLabel', () => {
  it('splits the two lines into tag and designation', () => {
    assert.deepEqual(parseYellowLabel('-QA1 -LBB01'), { tag: 'QA1', designation: 'LBB01' });
  });

  it('accepts a line break, no separator or lower case', () => {
    assert.deepEqual(parseYellowLabel('-QA1\n-LBB01'), { tag: 'QA1', designation: 'LBB01' });
    assert.deepEqual(parseYellowLabel('-QA1-FCB03A'), { tag: 'QA1', designation: 'FCB03A' });
    assert.deepEqual(parseYellowLabel(' - qa1  - mcb01 '), { tag: 'QA1', designation: 'MCB01' });
  });

  it('reads a one-line label as the designation only', () => {
    assert.deepEqual(parseYellowLabel('-TB244'), { tag: null, designation: 'TB244' });
  });

  it('does not guess when the label has more than two parts or none', () => {
    assert.deepEqual(parseYellowLabel('-QA1 -LBB01 -X2'), { tag: null, designation: null });
    assert.deepEqual(parseYellowLabel('---'), { tag: null, designation: null });
    assert.deepEqual(parseYellowLabel(null), { tag: null, designation: null });
  });
});

describe('normalizeValue', () => {
  it('brings the model text to the recorded spelling', () => {
    assert.equal(normalizeValue('yellowLabel', '-QA1\n-LBB01'), '-QA1 -LBB01');
    assert.equal(normalizeValue('idNo', 'oe/ 260603600069'), 'OE/260603600069');
    assert.equal(normalizeValue('ratedCurrent', '5000 A'), '5000A');
    assert.equal(normalizeValue('productOptions', 'Z= D80  F40'), 'Z D80 F40');
    assert.equal(normalizeValue('panoSira', '002 010'), '002010');
  });

  it('never changes characters: O stays O, 0 stays 0', () => {
    assert.equal(normalizeValue('ratedCurrent', '500OA'), '500OA');
  });

  it('treats empty, non-text and absurdly long values as unread', () => {
    assert.equal(normalizeValue('idNo', '  '), null);
    assert.equal(normalizeValue('idNo', null), null);
    assert.equal(normalizeValue('idNo', 42), null);
    assert.equal(normalizeValue('yellowLabel', 'x'.repeat(201)), null);
  });
});

describe('scoreField', () => {
  const idNo = field('circuit_breaker', 'idNo');
  const good = { definition: idNo, value: 'OE/260603600069', confidence: 0.95, lowQuality: false };

  it('adds the signals: format 60, confidence 25, catalogue 15', () => {
    assert.equal(scoreField({ ...good, known: new Set(['OE/260603600069']) }).score, 100);
    assert.deepEqual(scoreField(good), { score: 85, note: null });
    assert.equal(scoreField({ ...good, confidence: 0.8 }).score, SIGNALS.format);
  });

  it('subtracts 15 for a borderline photo and clamps to 0–100', () => {
    assert.equal(scoreField({ ...good, lowQuality: true }).score, 70);
    const bad = scoreField({ ...good, value: 'OE/2606', confidence: 0.2, lowQuality: true });
    assert.equal(bad.score, 0);
  });

  it('explains the most important reason in one line', () => {
    assert.equal(scoreField({ ...good, value: 'OE/2606036' }).note, 'Format beklenen desene uymuyor: OE/ + 12 rakam');
    assert.equal(scoreField({ ...good, confidence: 0.5 }).note, 'Model emin değil — değeri fotoğrafla karşılaştır');
    assert.match(scoreField({ ...good, lowQuality: true }).note, /kalitesi sınırda/);
  });

  it('does not warn about a value that is not recorded yet: a new device has a new ID No', () => {
    assert.deepEqual(scoreField({ ...good, known: new Set(['OE/260603600079']) }), { score: 85, note: null });
  });

  it('never shows a success score above a caution note', () => {
    for (const value of ['OE/260603600069', 'OE/2606036']) {
      for (const confidence of [0.95, 0.5, null]) {
        for (const lowQuality of [false, true]) {
          for (const known of [undefined, new Set(['OE/260603600069']), new Set(['OE/260603600079'])]) {
            for (const verdict of ['none', 'agrees']) {
              const ocr = verdict === 'agrees' ? { verdict, ocrValue: value } : { verdict: 'none' };
              const { score, note } = scoreField({ definition: idNo, value, confidence, known, lowQuality, ocr });
              if (note) assert.ok(score < 80, `${score} with "${note}"`);
            }
          }
        }
      }
    }
    // A recorded value read confidently from a borderline photo: yellow with the photo note, not green.
    const borderline = scoreField({ ...good, lowQuality: true, known: new Set([good.value]) });
    assert.deepEqual(borderline, { score: 79, note: 'Fotoğraf kalitesi sınırda — değeri fotoğrafla karşılaştır' });
  });

  it('scores an unread value 0 with a note to type it', () => {
    assert.deepEqual(scoreField({ ...good, value: null, confidence: null }), {
      score: 0,
      note: 'Fotoğrafta okunamadı — değeri elle gir',
    });
  });

  it('accepts the real breaker formats of the PL', () => {
    const cases = {
      yellowLabel: ['-QA1 -LBB01', '-QA1 -FCB03A'],
      ratedCurrent: ['5000A', '250A'],
      productCode: ['3WA1350-5FE61-1AA4', '3WA1110-4AE02-0AA0', '3VA2225-6HN32-0AA0'],
      productOptions: ['Z D80 F40', 'Z C11 D80 F40 R30 R55'],
    };
    for (const [key, values] of Object.entries(cases)) {
      for (const value of values) {
        assert.equal(scoreField({ ...good, definition: field('circuit_breaker', key), value }).note, null, `${key} ${value}`);
      }
    }
  });

  it('adds 30 when OCR agrees and drops the model-doubt note', () => {
    const doubtful = { ...good, confidence: 0.5 };
    assert.deepEqual(scoreField({ ...doubtful, ocr: { verdict: 'agrees' } }), { score: SIGNALS.format + 30, note: null });
    assert.equal(scoreField({ ...good, ocr: { verdict: 'agrees' } }).score, 100);
  });

  it('caps at 45 and says what OCR read when it read a different pattern-valid value', () => {
    const scored = scoreField({ ...good, known: new Set(['OE/260603600069']), ocr: { verdict: 'disagrees', ocrValue: 'OE/260603600060' } });
    assert.equal(scored.score, OCR_DISAGREES_CAP);
    assert.equal(scored.note, 'OCR farklı okudu: OE/260603600069 / OE/260603600060');
  });

  it('never penalises an OCR that found nothing', () => {
    assert.deepEqual(scoreField({ ...good, ocr: { verdict: 'none', ocrValue: null } }), scoreField(good));
  });

  it('flags a photo outside the comfortable brightness/sharpness range', () => {
    assert.equal(isLowQuality({ brightness: 130, sharpness: 300 }), false);
    assert.equal(isLowQuality({ brightness: config.quality.lowBrightness - 1, sharpness: 300 }), true);
    assert.equal(isLowQuality({ brightness: 130, sharpness: config.quality.lowSharpness - 1 }), true);
  });
});

describe('compareWithOcr', () => {
  const idNo = field('circuit_breaker', 'idNo');
  const current = field('circuit_breaker', 'ratedCurrent');
  const yellow = field('circuit_breaker', 'yellowLabel');
  const compare = (definition, value, ocrText) => compareWithOcr({ definition, deviceType: 'circuit_breaker', value, ocrText });

  it('agrees on the same value whatever the whitespace', () => {
    assert.deepEqual(compare(current, '1000A', 'In max 1000 A\n66 kA'), { verdict: 'agrees', ocrValue: '1000A' });
    assert.deepEqual(compare(idNo, 'OE/260603600069', 'ID-No.: OE/ 260603600069'), { verdict: 'agrees', ocrValue: 'OE/260603600069' });
  });

  it('disagrees on a different pattern-valid reading even if it is one edit away', () => {
    assert.deepEqual(compare(idNo, 'OE/260603600069', 'OE/260603600060'), { verdict: 'disagrees', ocrValue: 'OE/260603600060' });
    assert.equal(compare(current, '5000A', 'In max 1000 A').verdict, 'disagrees');
  });

  it('agrees through a length-scaled fuzzy match when OCR has no pattern-valid reading', () => {
    assert.equal(compare(idNo, 'OE/260603600069', '0E/26O603600069').verdict, 'agrees');
  });

  it('suggests only when the vision value is missing and OCR found exactly one candidate', () => {
    assert.deepEqual(compare(idNo, null, 'OE/260603600069'), { verdict: 'suggestion', ocrValue: 'OE/260603600069' });
    assert.equal(compare(idNo, null, 'OE/260603600069 OE/260603600079').verdict, 'none');
    assert.deepEqual(ocrSuggestion(), { score: 40, note: 'Yalnızca OCR okudu — doğrula' });
  });

  it('gives no signal for fields not marked ocr (yellow label) or without OCR text', () => {
    assert.equal(compare(yellow, '-QA1 -LBB01', '-QA1\n-LBB01').verdict, 'none');
    assert.equal(compare(yellow, null, '-QA1 -LBB01').verdict, 'none');
    assert.equal(compare(idNo, 'OE/260603600069', null).verdict, 'none');
  });
});

describe('buildPrompt', () => {
  it('asks for the breaker fields but not tag or designation', () => {
    assert.deepEqual(
      promptFields('circuit_breaker').map((f) => f.key),
      ['yellowLabel', 'idNo', 'ratedCurrent', 'productCode', 'productOptions'],
    );
    const { text, schema } = buildPrompt('circuit_breaker');
    assert.doesNotMatch(text, /- tag:|- designation:/);
    assert.match(text, /return null/);
    assert.deepEqual(schema.required, ['yellowLabel', 'idNo', 'ratedCurrent', 'productCode', 'productOptions']);
  });

  it('makes every value nullable in the response schema', () => {
    const { schema } = buildPrompt('panel_label');
    for (const property of Object.values(schema.properties)) {
      assert.equal(property.properties.value.nullable, true);
    }
  });
});

describe('readFields (Gemini REST)', () => {
  const image = { buffer: Buffer.from('jpeg'), mimeType: 'image/jpeg' };
  const call = () => readFields({ image, prompt: 'read', schema: { type: 'OBJECT' } });
  const answer = (payload) => (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
  };

  it('sends the image, prompt and schema with temperature 0 and returns the parsed JSON', async () => {
    let seen;
    respond = (req, res) => {
      seen = req;
      answer({ candidates: [{ content: { parts: [{ text: '{"idNo":{"value":null,"confidence":0}}' }] } }] })(req, res);
    };
    assert.deepEqual(await call(), { idNo: { value: null, confidence: 0 } });
    assert.equal(seen.url, '/v1beta/models/test-model:generateContent');
    assert.equal(seen.headers['x-goog-api-key'], 'test-key');
    assert.equal(seen.body.generationConfig.temperature, 0);
    assert.equal(seen.body.generationConfig.responseMimeType, 'application/json');
    assert.deepEqual(seen.body.contents[0].parts[0].inlineData, { mimeType: 'image/jpeg', data: 'anBlZw==' });
  });

  it('reports an API error with its status and message', async () => {
    respond = (req, res) =>
      res.writeHead(429, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'quota' } }));
    await assert.rejects(call(), { code: 'VISION_REQUEST_FAILED', message: /429: quota/ });
  });

  it('reports a blocked or malformed answer', async () => {
    respond = answer({ promptFeedback: { blockReason: 'SAFETY' } });
    await assert.rejects(call(), { code: 'VISION_INVALID_RESPONSE', message: /SAFETY/ });
    respond = answer({ candidates: [{ content: { parts: [{ text: '{not json' }] } }] });
    await assert.rejects(call(), { code: 'VISION_INVALID_RESPONSE' });
  });

  it('gives up after the timeout, retried once', async () => {
    let calls = 0;
    respond = () => calls++; // never answers
    await assert.rejects(call(), { code: 'VISION_TIMEOUT' });
    assert.equal(calls, 2);
  });

  it('retries once on 503 and returns the second answer', async () => {
    let calls = 0;
    respond = (req, res) => {
      if (++calls === 1) return res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":{"message":"busy"}}');
      answer({ candidates: [{ content: { parts: [{ text: '{"idNo":{"value":null,"confidence":0}}' }] } }] })(req, res);
    };
    assert.deepEqual(await call(), { idNo: { value: null, confidence: 0 } });
    assert.equal(calls, 2);
  });

  it('does not retry an error that a retry cannot fix (429 quota)', async () => {
    let calls = 0;
    respond = (req, res) => {
      calls++;
      res.writeHead(429, { 'content-type': 'application/json' }).end('{"error":{"message":"quota"}}');
    };
    await assert.rejects(call(), { status: 429 });
    assert.equal(calls, 1);
  });

  describe('without a key', () => {
    const { apiKey } = config.gemini;
    before(() => {
      config.gemini.apiKey = null;
    });
    after(() => {
      config.gemini.apiKey = apiKey;
    });

    it('does not call the API', async () => {
      await assert.rejects(call(), { code: 'VISION_NOT_CONFIGURED' });
    });
  });
});

describe('OCR matching (match.js)', () => {
  it('normalises case, spaces, dashes and the O/0 I/1 S/5 B/8 confusions', () => {
    assert.equal(normalize('3wa1110-3ae02-0aa0'), normalize('3WA111O 3AE02 OAA0'));
    assert.equal(normalize(' OE/26 1006'), '0E/261006');
  });

  it('scales the allowed edit distance with the value length', () => {
    assert.equal(maxDistance('5000A'), 0);
    assert.equal(maxDistance('OE/260000000143'), 1);
    assert.equal(maxDistance('3WA1110-3AE02-0AA0'), 2);
  });

  it('never treats a different short value as agreement (5000A / 1000A)', () => {
    assert.equal(fuzzyContains('In 1000A max', '5000A'), false);
    assert.equal(fuzzyContains('In 5OOOA max', '5000A'), true);
  });

  it('tolerates small OCR slips on long values only', () => {
    assert.equal(fuzzyContains('ID-No. OE/26000000014', 'OE/260000000143'), true);
    assert.equal(fuzzyContains('3WA1110-3AE02-0AAO Z=D80', '3WA1110-3AE02-0AA0'), true);
    assert.equal(fuzzyContains('OE/260700700047', 'OE/260000000047'), false);
  });

  it('finds pattern matches inside text with the field patterns of deviceTypes.js', () => {
    const text = 'ID-No.\nOE/260000000143 3WA1110-3AE02-0AA0\nXOE/2600000001431';
    assert.deepEqual(findCandidates(text, 'idNo'), ['OE/260000000143']);
    assert.deepEqual(findCandidates(text, 'productCode'), ['3WA1110-3AE02-0AA0']);
    assert.deepEqual(findCandidates('', 'idNo'), []);
    assert.deepEqual(findCandidates(text, 'tag'), []);
  });

  it('ignores whitespace in the read text: 1000 A, OE/ 2610…, two-line labels', () => {
    assert.deepEqual(findCandidates('In max 1000 A\n66 kA', 'ratedCurrent'), ['1000A']);
    assert.deepEqual(findCandidates('ID-No.: OE/ 260000000143', 'idNo'), ['OE/260000000143']);
    assert.deepEqual(findCandidates('SIEMENS\n-QA1\n-LBB01\nWA11', 'yellowLabel'), ['-QA1-LBB01']);
  });

  it('takes the longest match at each position, not its prefixes', () => {
    assert.deepEqual(findCandidates('3WA1110-3AE02-0AA0\nZ D80  F40\n690 V', 'productOptions'), ['ZD80F40']);
  });

  it('compares values without whitespace on both sides', () => {
    assert.equal(sameValue('1000 A', '1000A'), true);
    assert.equal(sameValue('Z D80 F40', 'ZD80F40'), true);
    assert.equal(sameValue('1000A', '5000A'), false);
    assert.equal(fuzzyFind('In max 5OOO A', '5000A'), '5OOOA');
    assert.equal(fuzzyContains('In max 1000 A', '5000A'), false);
  });
});
