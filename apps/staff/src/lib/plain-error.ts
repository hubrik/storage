/** What went wrong in words. A failed check of the data's shape lists its issues as JSON: hide that. */
export function plainError(e: unknown, fallback = 'That did not work. Try again.'): string {
  return e instanceof Error && !e.message.startsWith('[') ? e.message : fallback;
}

/** Why the database said no. It writes that for people; anything else is a lost connection. */
export function refusal(e: unknown): string {
  const known = e && typeof e === 'object' && 'code' in e && 'message' in e && e.code;
  return known ? String(e.message) : 'No signal. Try again in a moment.';
}
