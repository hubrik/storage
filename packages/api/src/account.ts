// A person's own details: name, phone, and the extra emails on their account.
import { z } from 'zod';
import { emailSchema, otpSchema } from './auth';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export const myDetailsSchema = z.object({
  full_name: z.string().trim().min(1, 'Enter your name').max(120, 'That name is too long'),
  /** Empty means no phone number. */
  phone: z
    .string()
    .trim()
    .max(30, 'That phone number is too long')
    .regex(/^[\d\s()+.\-x]*$/i, 'Enter a valid phone number')
    .transform((p) => p || null),
});

export async function updateMyDetails(
  db: StorageClient,
  userId: string,
  input: z.input<typeof myDetailsSchema>,
): Promise<void> {
  const { error } = await db
    .from('profiles')
    .update(myDetailsSchema.parse(input))
    .eq('id', userId)
    .select('id')
    .single();
  if (error) fail(error);
}

/** Confirmed extra emails, oldest first. The main one is on the profile. */
export async function listExtraEmails(db: StorageClient, userId: string): Promise<string[]> {
  const { data, error } = await db
    .from('profile_emails')
    .select('email')
    .eq('profile_id', userId)
    .order('created_at');
  if (error) fail(error);
  return data.map((r) => r.email);
}

/** Sends a code to an email someone wants to add. */
export async function requestEmailCode(db: StorageClient, email: string): Promise<void> {
  const { error } = await db.rpc('request_email_code', { p_email: emailSchema.parse(email) });
  if (error) fail(error);
}

const confirmResultSchema = z.enum(['added', 'wrong', 'taken']);

/** Adds the email once its code is right. */
export async function confirmEmailCode(
  db: StorageClient,
  email: string,
  code: string,
): Promise<void> {
  const { data, error } = await db.rpc('confirm_email_code', {
    p_email: emailSchema.parse(email),
    p_code: otpSchema.parse(code),
  });
  if (error) fail(error);
  const result = confirmResultSchema.parse(data);
  if (result === 'wrong')
    throw new ActionError('That code did not work. Check it, or ask for a new one.');
  if (result === 'taken')
    throw new ActionError(
      'That email has its own account. Sign in with it and delete that account, then add it here.',
    );
}

export async function removeEmail(db: StorageClient, email: string): Promise<void> {
  const { error } = await db.rpc('remove_email', { p_email: email });
  if (error) fail(error);
}

/** Sign in with this confirmed extra email from now on. The old main email becomes an extra one. */
export async function makeMainEmail(db: StorageClient, email: string): Promise<void> {
  await invoke(db, 'change-main-email', { email });
}
