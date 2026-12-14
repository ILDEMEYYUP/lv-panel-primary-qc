// Modelin döndürdüğü metni alanın kayıt biçimine getirir. Yalnızca yazım farkı düzeltilir
// (boşluk, büyük/küçük harf, "Z=" yazımı); karakter tahmini yapılmaz, O/0 gibi ayrımlara dokunulmaz.

// Alanlar kısa kodlardır; bundan uzun bir değer okuma hatasıdır, okunamadı sayılır.
const MAX_VALUE_LENGTH = 200;

const NORMALIZERS = {
  yellowLabel: (v) => {
    const tokens = labelTokens(v);
    return tokens.length ? tokens.map((t) => `-${t}`).join(' ') : null;
  },
  idNo: (v) => v.replace(/\s+/g, '').toUpperCase(),
  ratedCurrent: (v) => v.replace(/\s+/g, '').toUpperCase(),
  productCode: (v) => v.replace(/\s+/g, '').toUpperCase(),
  // Etikette "Z= D80 F40", PL'de "Z D80 F40".
  productOptions: (v) => v.toUpperCase().replace(/^Z\s*=\s*/, 'Z '),
  orderNo: (v) => v.replace(/\s+/g, ''),
  panelNo: (v) => v.replace(/\s+/g, ''),
  lot: (v) => v.replace(/\s+/g, ''),
  panoSira: (v) => v.replace(/\s+/g, ''),
  typical: (v) => v.replace(/\s+/g, '').toUpperCase(),
};

export function normalizeValue(key, raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().replace(/\s+/g, ' ');
  if (!value || value.length > MAX_VALUE_LENGTH) return null;
  return (NORMALIZERS[key] ?? ((v) => v))(value) || null;
}

// Sarı etiket iki satırdır: "-QA1" (tag) ve "-LBB01" (designation). Model satırları boşluk, satır
// sonu ya da hiç ayırmadan ("-QA1-LBB01") verebilir; tireler ve boşluklar yalnızca ayraçtır.
// Tek satırlı etiket ("-TB244") yalnızca designation'dır. Üç ve daha fazla parça hangisinin
// ne olduğunu belirsiz bırakır: tahmin edilmez, ikisi de boş döner.
export function parseYellowLabel(text) {
  const tokens = typeof text === 'string' ? labelTokens(text) : [];
  if (tokens.length === 2) return { tag: tokens[0], designation: tokens[1] };
  if (tokens.length === 1) return { tag: null, designation: tokens[0] };
  return { tag: null, designation: null };
}

function labelTokens(text) {
  return text.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
}
