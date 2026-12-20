/** Turn a Supabase/Postgres error into a sentence for staff. Database messages are already written for people. */
export function errorMessage(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  return 'Something went wrong. Try again.';
}
