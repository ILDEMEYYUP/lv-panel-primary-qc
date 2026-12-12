// The API returns English labels; the UI is Turkish. Unknown keys fall back to the API label.
const DEVICE_TYPE_LABELS = {
  panel_label: 'Pano etiketi (sipariş / pano no)',
  circuit_breaker: 'Kesici',
  current_transformer: 'Akım trafosu',
  voltage_transformer: 'Gerilim trafosu',
};

const FIELD_LABELS = {
  orderNo: 'Sipariş numarası',
  panelNo: 'Pano numarası',
  yellowLabel: 'Sarı etiket bilgisi',
  idNo: 'ID No',
  ratedCurrent: 'In değeri',
  productCode: 'MLFB (3WA numarası)',
  ratio: 'Oran (Ratio)',
  serialNumber: 'Seri numarası (S.N.)',
};

export function deviceTypeLabel(key, fallback) {
  return DEVICE_TYPE_LABELS[key] ?? fallback ?? key;
}

export function fieldLabel(key, fallback) {
  return FIELD_LABELS[key] ?? fallback ?? key;
}

// Upload rejections, phrased as what went wrong and what to do about it.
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
};

export function uploadErrorText(err) {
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
