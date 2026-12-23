const plain = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').toLowerCase();

/** True when every word typed is somewhere in the text. Case, accents and apostrophes do not matter. */
export function matchesSearch(query: string, text: (string | null | undefined)[]): boolean {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const all = plain(text.filter(Boolean).join(' '));
  return words.every((w) => all.includes(w));
}
