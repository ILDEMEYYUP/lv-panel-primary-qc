// The score (0-100, computed by the server) drives colour only, never whether a field can be edited.
// Thresholds come from the UI spec: >=80 success, 50-79 warning, <50 danger.
export function scoreLevel(score) {
  if (score == null) return 'none';
  if (score >= 80) return 'success';
  if (score >= 50) return 'warning';
  return 'danger';
}

// A doubtful value always carries a reason; a bare number tells the operator nothing. The server's
// note says why this value is doubtful; the generic line is only a fallback.
export function scoreExplanation(field) {
  const level = scoreLevel(field.score);
  if (level === 'success') return null;
  if (field.note) return field.note;
  switch (level) {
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
