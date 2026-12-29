/** Where to go after signing in. Only same-site paths, never protocol-relative URLs. */
export function safeNext(next: unknown, otherwise: string): string {
  return typeof next === 'string' && next.startsWith('/') && !/^\/[/\\]/.test(next)
    ? next
    : otherwise;
}
