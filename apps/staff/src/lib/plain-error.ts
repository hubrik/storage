/** What went wrong in words. A failed check of the data's shape lists its issues as JSON: hide that. */
export function plainError(e: unknown, fallback = 'That did not work. Try again.'): string {
  return e instanceof Error && !e.message.startsWith('[') ? e.message : fallback;
}
