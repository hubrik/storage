import { z } from 'zod';
import { invoke } from './billing';
import type { StorageClient } from './client';

export const emailSchema = z.string().trim().toLowerCase().email();
export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code');

/**
 * The account for Apple's reviewers, who cannot open the email with a code. It has a fixed code
 * instead, which is its password: nobody else has one, so a fixed code opens no other account.
 * Making it and filling it: docs/production.md.
 */
export const REVIEW_EMAIL = 'review@stor.ist';

/** Customers sign in with an email one-time code. `name` is kept only if this makes a new account. */
export async function sendEmailCode(
  db: StorageClient,
  email: string,
  allowSignup = true,
  name?: string,
) {
  const parsed = emailSchema.parse(email);
  if (parsed === REVIEW_EMAIL) return;
  const { error } = await db.auth.signInWithOtp({
    email: parsed,
    options: { shouldCreateUser: allowSignup, data: name ? { full_name: name } : undefined },
  });
  // The database refuses a new account for an email that is an extra one on another account
  // (private.check_auth_email); the auth server only passes on that the account was not saved.
  if (error?.message.startsWith('Database error saving new user'))
    throw new Error(
      'We could not sign you in with this email. If you added it to your account as an extra email, use your main email.',
    );
  if (error) throw error;
}

export async function verifyEmailCode(db: StorageClient, email: string, code: string) {
  const parsed = emailSchema.parse(email);
  const token = otpSchema.parse(code);
  const { data, error } =
    parsed === REVIEW_EMAIL
      ? await db.auth.signInWithPassword({ email: parsed, password: token })
      : await db.auth.verifyOtp({ email: parsed, token, type: 'email' });
  if (error) throw error;
  return data.session;
}

/**
 * A one-time token that signs in someone's Apple Watch, for the phone to hand over. The watch trades
 * it for a session of its own.
 */
export async function askWatchToken(db: StorageClient): Promise<string> {
  const answer = await invoke(db, 'watch-sign-in', {});
  return z.object({ token_hash: z.string().min(1) }).parse(answer).token_hash;
}
