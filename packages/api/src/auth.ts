import { z } from 'zod';
import type { StorageClient } from './client';

export const emailSchema = z.string().trim().toLowerCase().email();
export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code');

/** Customers sign in with an email one-time code. `name` is kept only if this makes a new account. */
export async function sendEmailCode(
  db: StorageClient,
  email: string,
  allowSignup = true,
  name?: string,
) {
  const parsed = emailSchema.parse(email);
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
  const { data, error } = await db.auth.verifyOtp({
    email: emailSchema.parse(email),
    token: otpSchema.parse(code),
    type: 'email',
  });
  if (error) throw error;
  return data.session;
}
