// The API returns English labels; the UI is Turkish. Unknown keys fall back to the API label.
const DEVICE_TYPE_LABELS = {
  panel_label: 'Pano etiketi (sipariş / pano no)',
  circuit_breaker: 'Kesici',
  current_transformer: 'Akım trafosu',
  voltage_transformer: 'Gerilim trafosu',
  relay: 'Röle / sayaç',
};

const FIELD_LABELS = {
  orderNo: 'Sipariş numarası',
  panelNo: 'Pano numarası',
  lot: 'LOT',
  panoSira: 'Pano sıra',
  typical: 'Tek hat tipik',
  yellowLabel: 'Sarı etiket bilgisi',
  tag: 'Tag',
  designation: 'Tanım (designation)',
  idNo: 'ID No',
  ratedCurrent: 'In değeri',
  productCode: 'MLFB (3WA numarası)',
  productOptions: 'Opsiyonlar (Z=)',
  ratio: 'Oran (Ratio)',
  serialNumber: 'Seri numarası (S.N.)',
};

// Format examples shown as placeholders; values are illustrative, not from a real order.
const FIELD_EXAMPLES = {
  panel_label: { orderNo: '7024000001', panelNo: '10', lot: '1', panoSira: '002010', typical: 'FCB1' },
  circuit_breaker: {
    yellowLabel: '-QA1 -MCB01',
    tag: 'QA1',
    designation: 'MCB01',
    idNo: 'OE/260000000001',
    ratedCurrent: '5000A',
    productCode: '3WA1350-5FE61-8EA4',
    productOptions: 'Z C11 D80 F40',
  },
  current_transformer: { yellowLabel: '-BC01', designation: 'BC01', ratio: '5000/1A', serialNumber: '26000001' },
  voltage_transformer: { yellowLabel: '-TB244', designation: 'TB244', serialNumber: '2026-000001' },
  relay: { yellowLabel: '-XG101', designation: 'XG101', serialNumber: '26000001' },
};

export function deviceTypeLabel(key, fallback) {
  return DEVICE_TYPE_LABELS[key] ?? fallback ?? key;
}

export function fieldLabel(key, fallback) {
  return FIELD_LABELS[key] ?? fallback ?? key;
}

export function fieldExample(deviceType, key) {
  return FIELD_EXAMPLES[deviceType]?.[key];
}

// Order numbers are 7024 followed by 6 digits; the server checks the same rule.
const ORDER_NO_PATTERN = /^7024\d{6}$/;
const ORDER_NO_FORMAT = 'Sipariş no 7024 ile başlayan 10 rakam olmalı (ör. 7024064429)';

// The message to show under an order number input, or null when it is valid.
export function orderNoError(value) {
  if (!value) return 'Sipariş no gerekli';
  return ORDER_NO_PATTERN.test(value) ? null : ORDER_NO_FORMAT;
}

// API errors in Turkish. Upload rejections are phrased as what went wrong and what to do about it;
// anything unmapped falls back to the server's message.
const UPLOAD_ERRORS = {
  IMAGE_RESOLUTION_TOO_LOW: 'Çözünürlük düşük — etikete yaklaşarak yeniden çek',
  IMAGE_TOO_DARK: 'Karanlık — daha aydınlık bir yerde veya flaşla yeniden çek',
  IMAGE_TOO_BRIGHT: 'Çok parlak — doğrudan ışık ve yansımadan kaçınarak yeniden çek',
  IMAGE_TOO_BLURRY: 'Bulanık — kamerayı sabit tutup etikete odaklanarak yeniden çek',
  IMAGE_DECODE_FAILED: 'Dosya okunamadı — bozuk olabilir',
  IMAGE_DIMENSIONS_TOO_LARGE: 'Görsel boyutu çok büyük',
  FILE_TOO_LARGE: 'Dosya çok büyük',
  UNSUPPORTED_FORMAT: 'Desteklenmeyen format — yalnızca JPG, JPEG veya PNG',
  NETWORK_ERROR: 'Sunucuya ulaşılamadı',
  IMAGE_ALREADY_REVIEWED: 'Bu fotoğraf zaten onaylanmış',
  DEVICE_TYPE_MISMATCH: 'Fotoğraf başka bir cihaz türüyle yüklenmiş',
  IMAGE_HAS_NO_PANEL: 'Panosuz yüklenen fotoğraf cihaza kaydedilemez',
  NOT_A_DEVICE: 'Pano etiketi bir cihaz değil; cihaz olarak kaydedilemez',
  DEVICE_NOT_IN_PANEL: 'Seçilen cihaz bu panoda değil',
  DEVICE_NOT_FOUND: 'Seçilen cihaz bulunamadı — sayfayı yenile',
  INVALID_ORDER_NO: ORDER_NO_FORMAT,
  ORDER_EXISTS: 'Bu sipariş no zaten kayıtlı',
  PANEL_EXISTS: 'Bu pano no bu siparişte zaten kayıtlı',
  PANEL_HAS_DEVICES: 'Bu panoda kayıtlı cihaz var; boş işaretlenemez',
  IS_A_DEVICE: 'Cihaz fotoğrafı cihaz olarak onaylanır',
  NOT_A_PANEL_LABEL: 'Bu fotoğraf pano etiketi değil',
  IMAGE_NOT_FOUND: 'Fotoğraf bulunamadı — kaldırılmış olabilir',
};

// Messages shown under the field the server rejected.
const MERGE_KEY_FORMATS = {
  idNo: 'Biçim hatalı — "OE/" ve 12 rakam olmalı (ör. OE/260603600069)',
  serialNumber: 'Biçim hatalı — boşluksuz 4–50 harf veya rakam; arada / - . olabilir',
};

const FIELD_ERRORS = {
  FIELD_REQUIRED: 'Gerekli',
  FIELD_TOO_LONG: 'Değer çok uzun',
  INVALID_ORDER_NO: ORDER_NO_FORMAT,
  ORDER_EXISTS: 'Bu sipariş no zaten kayıtlı',
  PANEL_EXISTS: 'Bu pano no bu siparişte zaten kayıtlı',
  DEVICE_EXISTS: 'Bu panodaki başka bir cihaza ait — aynı numara iki cihazda olamaz',
};

export function fieldErrorText(err) {
  const field = err.body?.field;
  if (!field) return null;
  if (err.code === 'MERGE_KEY_REQUIRED') return `${fieldLabel(field)} gerekli — cihaz bu numarayla kaydedilir`;
  if (err.code === 'INVALID_MERGE_KEY') return MERGE_KEY_FORMATS[field] ?? 'Biçim hatalı';
  if (err.code === 'MERGE_KEY_MISMATCH') {
    return `Seçilen cihaz ${err.body.deviceMergeKey} — bu fotoğraftaki ${fieldLabel(field)} farklı`;
  }
  return FIELD_ERRORS[err.code] ?? err.message;
}

// Why a photo could not be read automatically. The upload itself succeeded; values are typed by hand.
const EXTRACTION_ERRORS = {
  VISION_NOT_CONFIGURED: 'okuma servisi yapılandırılmamış',
  VISION_TIMEOUT: 'okuma servisi zamanında yanıt vermedi',
  VISION_REQUEST_FAILED: 'okuma servisine ulaşılamadı',
  VISION_INVALID_RESPONSE: 'okuma servisinden geçersiz yanıt geldi',
};

export function extractionErrorText(error) {
  return EXTRACTION_ERRORS[error?.code] ?? 'fotoğraf okunamadı';
}

// Not-found answers carry the numbers, so the operator sees which one is wrong.
export function errorText(err) {
  const { orderNo, panelNo } = err.body ?? {};
  if (err.code === 'ORDER_NOT_FOUND' && orderNo) return `Sipariş ${orderNo} kayıtlı değil`;
  if (err.code === 'PANEL_NOT_FOUND' && panelNo) return `Sipariş ${orderNo} içinde pano ${panelNo} kayıtlı değil`;
  return UPLOAD_ERRORS[err.code] ?? err.message;
}

// Quality problems the operator can fix by taking the photo again.
const RETAKE_CODES = new Set([
  'IMAGE_RESOLUTION_TOO_LOW',
  'IMAGE_TOO_DARK',
  'IMAGE_TOO_BRIGHT',
  'IMAGE_TOO_BLURRY',
]);

export function isQualityRejection(err) {
  return err.status === 422 && RETAKE_CODES.has(err.code);
}
