const HERE = 'https://here.invalid';

/** The path on this site that `value` leads to, read the way a browser reads it. Null for any other. */
export function pathHere(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || !URL.canParse(value, HERE))
    return null;
  const url = new URL(value, HERE);
  const path = url.pathname + url.search + url.hash;
  return url.origin === HERE && !path.startsWith('//') ? path : null;
}
