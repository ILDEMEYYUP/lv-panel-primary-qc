// Fotoğrafı yüklenebilecek cihaz/etiket türleri ve her birinden okunacak alanlar.
// Alan listesi proje tanım dokümanındaki (bölüm 3.1–3.4) tablolardan ve müşteriye giden primer
// listedeki (PL) kolonlardan alınmıştır. Sıra, arayüzdeki form sırasıdır.
// tag / designation / yellowLabel cihaz kaydında kolon (DEVICE_COLUMNS), diğerleri device_fields satırıdır.
// mergeKey: aynı cihaza ait fotoğrafları tek kayıtta birleştiren alan. Onayda boş olamaz ve
// formatı (pattern) tutmalıdır; ID No büyük harfe çevrilir (oe/… → OE/…).
//
// Görselden okuma (extraction/): extract: true olan türler okunur, diğerleri elle girilir.
// Alan tanımındaki pattern okunan değerin skorunu belirler (onayda yalnızca mergeKey'inki zorunludur),
// hint skor notunda operatöre gösterilir (Türkçe), location modele değerin nerede olduğunu anlatır.
// derivedFrom: modelden istenmez, okunan başka bir alandan türetilir (extraction/parsers.js).
// ocr: ikinci okuyucunun (OCR) bu alanın skoruna sinyal verdiği alanlar. Yalnızca saha fotoğraflarında ölçülüp
// doğrulananlar işaretlidir (scripts/ocr-measurement.md); sarı etiket ölçüldü ve bilinçli olarak dışarıda.
// reportRequired: PL raporunda dolu olması beklenen alan. Boşsa cihaz "eksik" sayılır; kaydı engellemez
// (onayda tek zorunlu alan mergeKey'dir), yalnızca listede rozet, filtre ve rapordaki uyarı içindir.
// PL sarı etiketin kendisini değil, ondan türeyen tag ve designation'ı basar: zorunlu olan onlardır, nereden
// geldikleri (etiketten ya da elle) fark etmez. Tanımında hiç işaret olmayan türün eksikliği bilinmez.
export const DEVICE_COLUMNS = ['tag', 'designation', 'yellowLabel'];

// ID No: "OE/" + 12 rakam (PL ve kesici etiketlerinde hep bu biçimde).
const ID_NO = {
  pattern: '^OE/\\d{12}$',
  format: 'OE/ followed by 12 digits, e.g. OE/260603600069',
  hint: 'OE/ + 12 rakam',
  uppercase: true,
};
// Seri numaraları üreticiye göre değişir (26060894, 2026-010068, 26/174076): harf/rakam ile başlayıp
// biten, arada / - . olabilen, boşluksuz 4–50 karakter.
const SERIAL = {
  pattern: '^[A-Za-z0-9](?:[A-Za-z0-9/.-]{2,48})[A-Za-z0-9]$',
  format: '4–50 letters or digits, optionally separated by / - . (no spaces)',
  hint: 'boşluksuz 4–50 harf veya rakam',
};
export const DEVICE_TYPES = {
  panel_label: {
    label: 'Panel Label (Order / Panel No)',
    mergeKey: null,
    extract: true,
    fields: [
      {
        key: 'orderNo',
        label: 'Order/Project Number',
        pattern: '^7024\\d{6}$',
        format: '10 digits starting with 7024, e.g. 7024068125',
        hint: '7024 ile başlayan 10 rakam',
        location: 'The number at the top left of the panel label, next to "SIVACON".',
      },
      {
        key: 'panelNo',
        label: 'Panel Number (Single-Line Panel)',
        pattern: '^\\d{1,3}$',
        format: '1–3 digits, e.g. 10',
        hint: '1–3 rakam',
        location: 'The value after "TEK H. PANO".',
      },
      {
        key: 'lot',
        label: 'LOT',
        pattern: '^\\d{1,3}$',
        format: '1–3 digits, e.g. 1',
        hint: '1–3 rakam',
        location: 'The value after "LOT".',
      },
      {
        key: 'panoSira',
        label: 'Panel Sequence (PANO SIRA)',
        pattern: '^\\d{6}$',
        format: '6 digits, e.g. 002010',
        hint: '6 rakam (ör. 002010)',
        location: 'The value after "PANO SIRA", including leading zeros.',
      },
      {
        key: 'typical',
        label: 'Single-Line Typical (TEK H. TİPİK)',
        pattern: '^[A-Z]{2,4}\\d{1,2}[A-Z]?$',
        format: 'letters followed by digits, e.g. FCB1',
        hint: 'harf + rakam (ör. FCB1)',
        location: 'The value after "TEK H. TIPIK".',
      },
    ],
  },
  circuit_breaker: {
    label: 'Circuit Breaker',
    mergeKey: 'idNo',
    extract: true,
    fields: [
      {
        key: 'yellowLabel',
        label: 'Yellow Label Info',
        pattern: '^-[A-Z]{1,3}\\d{1,3} -[A-Z]{2,4}\\d{2,3}[A-Z]?$',
        format: 'the two lines of the sticker, each starting with "-", separated by one space, e.g. -QA1 -LBB01',
        hint: '-TAG -TANIM (ör. -QA1 -LBB01)',
        location: 'The small yellow sticker on the front, usually two lines such as "-QA1" and "-LBB01".',
      },
      {
        key: 'tag',
        label: 'Tag (e.g. QA1)',
        derivedFrom: 'yellowLabel',
        pattern: '^[A-Z]{1,3}\\d{1,3}$',
        hint: 'harf + rakam (ör. QA1)',
        reportRequired: true,
      },
      {
        key: 'designation',
        label: 'Designation (e.g. MCB01)',
        derivedFrom: 'yellowLabel',
        pattern: '^[A-Z]{2,4}\\d{2,3}[A-Z]?$',
        hint: 'harf + rakam (ör. LBB01, FCB03A)',
        reportRequired: true,
      },
      {
        key: 'idNo',
        label: 'ID NO',
        ...ID_NO,
        ocr: true,
        reportRequired: true,
        location: 'Printed after "ID-No." on the white side label next to the QR code, and vertically at the right edge of the front.',
      },
      {
        key: 'ratedCurrent',
        label: 'In (Rated Current)',
        pattern: '^\\d{2,4}A$',
        format: 'digits followed by A, no space, e.g. 5000A',
        ocr: true,
        reportRequired: true,
        hint: 'rakam + A (ör. 5000A)',
        location: 'The rated current marked "In" on the rating plate at the top right of the front.',
      },
      {
        key: 'productCode',
        label: '3WA Number',
        pattern: '^3(?:WA|VA)\\d{4}-\\d[A-Z]{2}\\d{2}-\\d[A-Z]{2}\\d$',
        format: 'e.g. 3WA1350-5FE61-1AA4',
        ocr: true,
        reportRequired: true,
        hint: '3WA1350-5FE61-1AA4 biçimi',
        location: 'The large order number starting with 3WA (or 3VA) on the side label.',
      },
      {
        key: 'productOptions',
        label: 'Options (Z=)',
        pattern: '^Z(?: [A-Z]\\d{2})+$',
        format: '"Z" followed by the option codes separated by single spaces, e.g. Z D80 F40',
        hint: 'Z ve boşlukla ayrılmış kodlar (ör. Z D80 F40)',
        location: 'The line starting with "Z=" directly below the 3WA number on the side label.',
      },
    ],
  },
  current_transformer: {
    label: 'Current Transformer',
    mergeKey: 'serialNumber',
    fields: [
      { key: 'yellowLabel', label: 'Yellow Label Info' },
      { key: 'designation', label: 'Designation (e.g. BC01)' },
      { key: 'ratio', label: 'Ratio' },
      { key: 'serialNumber', label: 'Serial Number (S.N.)', ...SERIAL },
    ],
  },
  voltage_transformer: {
    label: 'Voltage Transformer',
    mergeKey: 'serialNumber',
    fields: [
      { key: 'yellowLabel', label: 'Yellow Label Info' },
      { key: 'designation', label: 'Designation (e.g. TB244)' },
      { key: 'serialNumber', label: 'Serial Number', ...SERIAL },
    ],
  },
  // PL'deki "Relay No / Sayaç No" kolonu (ör. XG101:0422510452).
  relay: {
    label: 'Relay / Meter',
    mergeKey: 'serialNumber',
    fields: [
      { key: 'yellowLabel', label: 'Yellow Label Info' },
      { key: 'designation', label: 'Designation (e.g. XG101)' },
      { key: 'serialNumber', label: 'Serial Number', ...SERIAL },
    ],
  },
};

export function isDeviceType(value) {
  return Object.hasOwn(DEVICE_TYPES, value);
}

export function listDeviceTypes() {
  return Object.entries(DEVICE_TYPES).map(([key, def]) => ({ key, ...def }));
}

// Yüklemede her alan boş açılır; okuma başarılı olursa değer, skor ve not sonradan yazılır.
export function emptyFields(deviceType) {
  return DEVICE_TYPES[deviceType].fields.map(({ key, label }) => ({
    key,
    label,
    value: null,
    confidence: null,
    score: null,
    note: null,
  }));
}
