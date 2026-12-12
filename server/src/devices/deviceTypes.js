// Fotoğrafı yüklenebilecek cihaz/etiket türleri ve her birinden okunacak alanlar.
// Alan listesi proje tanım dokümanındaki (bölüm 3.1–3.4) tablolardan ve müşteriye giden primer
// listedeki (PL) kolonlardan alınmıştır. Sıra, arayüzdeki form sırasıdır.
// tag / designation / yellowLabel cihaz kaydında kolon (DEVICE_COLUMNS), diğerleri device_fields satırıdır.
// mergeKey: aynı cihaza ait fotoğrafları tek kayıtta birleştiren alan. Onayda boş olamaz ve
// formatı (pattern) tutmalıdır; ID No büyük harfe çevrilir (oe/… → OE/…).
export const DEVICE_COLUMNS = ['tag', 'designation', 'yellowLabel'];

// ID No: "OE/" + 12 rakam (PL ve kesici etiketlerinde hep bu biçimde).
const ID_NO = { pattern: '^OE/\\d{12}$', format: 'OE/ followed by 12 digits, e.g. OE/260603600069', uppercase: true };
// Seri numaraları üreticiye göre değişir (26060894, 2026-010068, 26/174076): harf/rakam ile başlayıp
// biten, arada / - . olabilen, boşluksuz 4–50 karakter.
const SERIAL = {
  pattern: '^[A-Za-z0-9](?:[A-Za-z0-9/.-]{2,48})[A-Za-z0-9]$',
  format: '4–50 letters or digits, optionally separated by / - . (no spaces)',
};
export const DEVICE_TYPES = {
  panel_label: {
    label: 'Panel Label (Order / Panel No)',
    mergeKey: null,
    fields: [
      { key: 'orderNo', label: 'Order/Project Number' },
      { key: 'panelNo', label: 'Panel Number (Single-Line Panel)' },
      { key: 'lot', label: 'LOT' },
      { key: 'panoSira', label: 'Panel Sequence (PANO SIRA)' },
      { key: 'typical', label: 'Single-Line Typical (TEK H. TİPİK)' },
    ],
  },
  circuit_breaker: {
    label: 'Circuit Breaker',
    mergeKey: 'idNo',
    fields: [
      { key: 'yellowLabel', label: 'Yellow Label Info' },
      { key: 'tag', label: 'Tag (e.g. QA1)' },
      { key: 'designation', label: 'Designation (e.g. MCB01)' },
      { key: 'idNo', label: 'ID NO', ...ID_NO },
      { key: 'ratedCurrent', label: 'In (Rated Current)' },
      { key: 'productCode', label: '3WA Number' },
      { key: 'productOptions', label: 'Options (Z=)' },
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

// OCR henüz bağlı değil: her alan boş ve güven skoru olmadan döner,
// kullanıcı onayı/düzeltmesi için arayüze bu yapı gönderilir.
export function emptyFields(deviceType) {
  return DEVICE_TYPES[deviceType].fields.map(({ key, label }) => ({
    key,
    label,
    value: null,
    confidence: null,
  }));
}
