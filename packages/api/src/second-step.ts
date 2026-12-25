// The team's second sign-in step: a code from an authenticator app, after the emailed one. The
// database decides who needs it (private.second_step) and gives no access before it is done.
import { z } from 'zod';
import { otpSchema } from './auth';
import type { StorageClient } from './client';

/**
 * none: a customer. done: passed. enter: has an authenticator and has not given its code. set_up: must
 * set one up first. offered: has none, and may go on without.
 */
export const secondStepSchema = z.enum(['none', 'done', 'enter', 'set_up', 'offered']);
export type SecondStep = z.infer<typeof secondStepSchema>;

export async function getSecondStep(db: StorageClient): Promise<SecondStep> {
  const { data, error } = await db.rpc('my_second_step');
  if (error) throw error;
  return secondStepSchema.parse(data);
}

/** Nothing opens until they do it. */
export const mustDoSecondStep = (step: SecondStep) => step === 'enter' || step === 'set_up';

export type Authenticator = { id: string; name: string };

async function factors(db: StorageClient) {
  const { data, error } = await db.auth.mfa.listFactors();
  if (error) throw error;
  return data.all.filter((f) => f.factor_type === 'totp');
}

export async function listAuthenticators(db: StorageClient): Promise<Authenticator[]> {
  return (await factors(db))
    .filter((f) => f.status === 'verified')
    .map((f) => ({ id: f.id, name: f.friendly_name ?? 'Authenticator app' }));
}

export type NewAuthenticator = {
  id: string;
  /** A picture for an img tag. */
  qr: string;
  /** For typing in by hand. */
  secret: string;
  /** Opens an authenticator app on the same phone. */
  uri: string;
};

/** Starts adding an authenticator. It counts once a code from it is confirmed. */
export async function startAuthenticator(
  db: StorageClient,
  now = new Date(),
): Promise<NewAuthenticator> {
  // Ones that were started and never confirmed are in the way.
  for (const f of await factors(db))
    if (f.status !== 'verified') await db.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await db.auth.mfa.enroll({
    factorType: 'totp',
    issuer: 'STOR.IST',
    // Each one needs its own name.
    friendlyName: `Added ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  });
  if (error) throw error;
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
}

const WRONG_CODE = 'That code did not work. Use the newest one that the app shows.';

export async function confirmAuthenticator(
  db: StorageClient,
  id: string,
  code: string,
): Promise<void> {
  const { error } = await db.auth.mfa.challengeAndVerify({
    factorId: id,
    code: otpSchema.parse(code),
  });
  if (error) throw new Error(error.code === 'mfa_verification_failed' ? WRONG_CODE : error.message);
}

/** The code may come from any of their authenticators. */
export async function enterSecondStep(db: StorageClient, code: string): Promise<void> {
  let failed: unknown = new Error('Your account has no authenticator app any more. Sign in again.');
  for (const { id } of await listAuthenticators(db)) {
    try {
      return await confirmAuthenticator(db, id, code);
    } catch (e) {
      failed = e;
    }
  }
  throw failed;
}

export async function removeAuthenticator(db: StorageClient, id: string): Promise<void> {
  const { error } = await db.auth.mfa.unenroll({ factorId: id });
  if (error) throw error;
  await db.auth.refreshSession();
}
