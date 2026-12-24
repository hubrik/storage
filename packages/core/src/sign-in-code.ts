/** How many digits are in the codes we email. */
export const CODE_LENGTH = 6;

/**
 * The code a field should hold after someone types, pastes or autofills. Spaces, dashes and words
 * around the code are dropped. A whole code pasted after digits already there replaces them; one
 * digit too many is ignored.
 */
export function nextCode(previous: string, text: string): string {
  const digits = text.replace(/\D/g, '');
  const added = digits.startsWith(previous) ? digits.slice(previous.length) : digits;
  return (added.length >= CODE_LENGTH ? added : digits).slice(0, CODE_LENGTH);
}
