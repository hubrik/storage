import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * A tool that spends money or cannot be undone first says what it would do and gives a code. It does
 * it when it is called again with that code. The code fits only the same words: another price or
 * another thing needs a new yes. Nothing is stored. The AI's access token, which the model itself
 * never sees, is the key.
 */
const sign = (key: string, nonce: string, about: string) =>
  createHmac('sha256', key).update(`${nonce}\n${about}`).digest('hex').slice(0, 32);

export function confirmCode(key: string, about: string): string {
  const nonce = randomBytes(6).toString('hex');
  return `${nonce}${sign(key, nonce, about)}`;
}

export function isConfirmed(key: string, about: string, code: string): boolean {
  const given = Buffer.from(code);
  const nonce = code.slice(0, 12);
  const right = Buffer.from(`${nonce}${sign(key, nonce, about)}`);
  return given.length === right.length && timingSafeEqual(given, right);
}

/** The same id each time for one yes, so that sending it twice does it once. */
export function idFrom(code: string): string {
  const h = createHmac('sha256', 'id').update(code).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
