import { z } from 'zod';
import type { StorageClient } from './client';

export const emailSchema = z.string().trim().toLowerCase().email();
export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code');

/** Customers sign in with an email one-time code. */
export async function sendEmailCode(db: StorageClient, email: string, allowSignup = true) {
  const parsed = emailSchema.parse(email);
  const { error } = await db.auth.signInWithOtp({
    email: parsed,
    options: { shouldCreateUser: allowSignup },
  });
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
