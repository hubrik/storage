/** "B-41" x 3 gives B-41, B-42, B-43, keeping zero padding ("B-09" x 2 gives B-09, B-10). */
export function numberedNames(start: string, count: number): string[] | null {
  const m = /^(.*?)(\d+)$/.exec(start);
  if (!m || m[1] === undefined || m[2] === undefined) return null;
  const prefix = m[1];
  const digits = m[2];
  const first = Number(digits);
  return Array.from(
    { length: count },
    (_, i) => prefix + String(first + i).padStart(digits.length, '0'),
  );
}
