// Confidence drives colour only, never whether a field can be edited.
// Thresholds come from the UI spec: >=80 success, 50-79 warning, <50 danger.
export function scoreLevel(confidence) {
  if (confidence == null) return 'none';
  if (confidence >= 80) return 'success';
  if (confidence >= 50) return 'warning';
  return 'danger';
}

// A doubtful value always carries a reason; a bare number tells the operator nothing.
export function scoreExplanation(field) {
  switch (scoreLevel(field.confidence)) {
    case 'none':
      return 'Otomatik okuma yok — değeri elle gir';
    case 'warning':
      return 'Okuma kesin değil — değeri fotoğrafla karşılaştır';
    case 'danger':
      return 'Düşük güven — değeri doğrula veya elle gir';
    default:
      return null;
  }
}
