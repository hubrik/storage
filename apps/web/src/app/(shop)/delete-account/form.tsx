'use client';
import {
  createStorageClient,
  deleteAccount,
  emailSchema,
  getDeletionBlockers,
  getMyProfile,
  otpSchema,
  sendEmailCode,
  verifyEmailCode,
} from '@storage/api';
import { useState, type FormEvent } from 'react';
import { env } from '@/lib/env';

type Step = 'email' | 'code' | 'confirm' | 'blocked' | 'done';
const field = 'min-h-12 rounded-xl border border-line-strong bg-white px-3 text-base font-normal';
const button = 'min-h-12 rounded-xl px-4 font-semibold text-white disabled:opacity-60';

/** Signs in for this one job only: nothing is stored, so closing the page signs them out. */
const oneTimeClient = () =>
  createStorageClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: 'delete-account' },
  });

export function DeleteForm({ help }: { help: string | null }) {
  const [db] = useState(oneTimeClient);
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [blockers, setBlockers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  /** Runs one step. `problem` is shown when it fails, unless the server says it better. */
  async function run(work: () => Promise<void>, problem: string, showServer = false) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError(showServer && e instanceof Error && e.message ? e.message : problem);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (step === 'email') {
      if (!emailSchema.safeParse(email).success) return setError('Enter a valid email address.');
      void run(async () => {
        // Never says whether an address has an account.
        await sendEmailCode(db, email, false).catch((err: unknown) => {
          const code = (err as { code?: string }).code;
          if (code !== 'otp_disabled' && code !== 'user_not_found' && code !== 'signup_disabled')
            throw err;
        });
        setStep('code');
      }, 'Could not send the code. Try again in a minute.');
    }
    if (step === 'code') {
      if (!otpSchema.safeParse(code).success)
        return setError('Enter the 6-digit code from the email.');
      void run(async () => {
        await verifyEmailCode(db, email, code);
        const profile = await getMyProfile(db);
        if (profile?.role !== 'customer') {
          setBlockers(['This is a team account. Ask an admin to remove it.']);
          return setStep('blocked');
        }
        const open = await getDeletionBlockers(db);
        setBlockers(open);
        setStep(open.length ? 'blocked' : 'confirm');
      }, 'That code did not work. Check it, or reload the page and ask for a new one.');
    }
    if (step === 'confirm')
      void run(
        async () => {
          await deleteAccount(db);
          setStep('done');
        },
        'Could not delete the account. Try again.',
        true,
      );
  }

  if (step === 'done')
    return (
      <p role="status" className="rounded-xl bg-green-tint p-4 font-semibold">
        Your account is deleted. You can close this page.
      </p>
    );
  if (step === 'blocked')
    return (
      <div role="status" className="space-y-2 rounded-xl bg-sale-tint p-4">
        <p className="font-semibold">You can delete your account once this is done:</p>
        <ul className="list-disc pl-5">
          {blockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
        {help && (
          <p>
            Need help? Write to{' '}
            <a href={`mailto:${help}`} className="font-semibold underline">
              {help}
            </a>
            .
          </p>
        )}
      </div>
    );
  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-4 rounded-xl border border-line bg-white p-4"
    >
      {step === 'email' && (
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          The email you use for Storage.ai
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={field}
          />
        </label>
      )}
      {step === 'code' && (
        <>
          <p className="text-sm text-muted">
            If {email} has an account, a 6-digit code is on its way to it.
          </p>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            6-digit code
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={field}
            />
          </label>
        </>
      )}
      {step === 'confirm' && (
        <p>
          Nothing is open on <strong>{email}</strong>. Deleting it is for good.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className={`${button} ${step === 'confirm' ? 'bg-danger' : 'bg-ink'}`}
      >
        {busy
          ? 'Working…'
          : step === 'email'
            ? 'Send me a code'
            : step === 'code'
              ? 'Continue'
              : 'Delete my account for good'}
      </button>
    </form>
  );
}
