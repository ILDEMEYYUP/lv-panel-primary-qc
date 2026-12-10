// Fotoğrafı yüklenebilecek cihaz/etiket türleri ve her birinden okunacak alanlar.
// Alan listesi proje tanım dokümanındaki (bölüm 3.1–3.4) tablolardan alınmıştır.
export const DEVICE_TYPES = {
  panel_label: {
    label: 'Panel Label (Order / Panel No)',
    fields: [
      { key: 'orderNo', label: 'Order/Project Number' },
      { key: 'panelNo', label: 'Panel Number (Single-Line Panel)' },
    ],
  },
  circuit_breaker: {
    label: 'Circuit Breaker',
    fields: [
      { key: 'yellowLabel', label: 'Yellow Label Info' },
      { key: 'idNo', label: 'ID NO' },
      { key: 'ratedCurrent', label: 'In (Rated Current)' },
      { key: 'productCode', label: '3WA Number' },
    ],
  },
  current_transformer: {
    label: 'Current Transformer',
    fields: [
      { key: 'ratio', label: 'Ratio' },
      { key: 'serialNumber', label: 'Serial Number (S.N.)' },
      { key: 'yellowLabel', label: 'Yellow Label Info' },
    ],
  },
  voltage_transformer: {
    label: 'Voltage Transformer',
    fields: [{ key: 'serialNumber', label: 'Serial Number' }],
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
