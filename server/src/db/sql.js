// A search term used inside LIKE '%…%' ESCAPE '\': %, _ and [ match themselves, not as wildcards.
export function escapeLike(value) {
  return value.replace(/[\\%_[]/g, (c) => `\\${c}`);
}
