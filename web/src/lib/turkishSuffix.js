// Turkish case suffixes after a number written in digits ("Pano 11'e", "Pano 6'daki"). The suffix follows how
// the number is read aloud: its last spoken word decides vowel harmony and consonant hardening. Panel names
// such as "15.MA001" are read by their trailing digits; a name that ends in letters has no reliable reading,
// so null is returned and the caller words the sentence without a suffix.

const ONES = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
const BACK_VOWELS = 'aıou';
const VOWELS = 'aeıioöuü';
const HARD_CONSONANTS = 'çfhkpsşt';

// The last word said when reading the number: 11 → "bir", 40 → "kırk", 100 → "yüz", 2000 → "bin".
function lastSpokenWord(digits) {
  const n = BigInt(digits);
  if (n === 0n) return 'sıfır';
  if (n % 10n !== 0n) return ONES[Number(n % 10n)];
  if (n % 100n !== 0n) return TENS[Number((n % 100n) / 10n)];
  if (n % 1000n !== 0n) return 'yüz';
  if (n % 1000000n !== 0n) return 'bin';
  return 'milyon';
}

function soundOf(text) {
  const digits = /(\d+)$/.exec(text)?.[1];
  if (!digits) return null;
  const word = lastSpokenWord(digits);
  const lastVowel = [...word].reverse().find((c) => VOWELS.includes(c));
  const last = word.at(-1);
  return { back: BACK_VOWELS.includes(lastVowel), endsInVowel: VOWELS.includes(last), hard: HARD_CONSONANTS.includes(last) };
}

// "11" → "11'e", "6" → "6'ya", "9" → "9'a"; null when the text does not end in digits.
export function dative(text) {
  const sound = soundOf(text);
  if (!sound) return null;
  return `${text}'${sound.endsInVowel ? 'y' : ''}${sound.back ? 'a' : 'e'}`;
}

// "11" → "11'deki", "6" → "6'daki", "3" → "3'teki", "40" → "40'taki"; null when the text does not end in digits.
export function locativeKi(text) {
  const sound = soundOf(text);
  if (!sound) return null;
  return `${text}'${sound.hard ? 't' : 'd'}${sound.back ? 'a' : 'e'}ki`;
}
