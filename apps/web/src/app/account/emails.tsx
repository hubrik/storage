'use client';
import {
  confirmEmailCode,
  emailSchema,
  makeMainEmail,
  otpSchema,
  removeEmail,
  requestEmailCode,
} from '@storage/api';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { danger, Field, plain, primary } from '@/components/action-form';
import { CodeInput } from '@/components/code-input';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/client';

const card = 'flex flex-col gap-3 rounded-xl border border-line bg-white p-4';

/** The main email, the extra ones, and adding another with a code. */
export function AccountEmails({ main, extras }: { main: string; extras: string[] }) {
  const router = useRouter();
  const [asking, setAsking] = useState<{ email: string; what: 'main' | 'remove' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult>(null);

  async function change() {
    if (!asking) return;
    const { email, what } = asking;
    setBusy(true);
    try {
      const db = createClient();
      await (what === 'main' ? makeMainEmail(db, email) : removeEmail(db, email));
      setResult({
        ok: true,
        message: what === 'main' ? `You now sign in with ${email}.` : `${email} was removed.`,
      });
      router.refresh();
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e) });
    } finally {
      setAsking(null);
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="emails" className="mt-8 flex flex-col gap-3">
      <h2 id="emails" className="font-display text-xl font-bold">
        Emails
      </h2>
      <p className="text-muted">
        You sign in with your main email. Bills and notices go to every email here.
      </p>
      <ul className="flex flex-col gap-3 [overflow-wrap:anywhere]">
        <li className={card}>
          <span>
            <span className="block font-semibold">{main}</span>
            <span className="text-sm text-muted">Main email</span>
          </span>
        </li>
        {extras.map((email) => (
          <li key={email} className={card}>
            <span className="font-semibold">{email}</span>
            {asking?.email === email ? (
              <>
                <p role="status">
                  {asking.what === 'main'
                    ? `Sign in with ${email}? From now on, sign-in codes go there. ${main} stays on your account.`
                    : `Remove ${email}? It no longer gets your bills and notices.`}
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void change()}
                    className={asking.what === 'main' ? primary : danger}
                  >
                    {asking.what === 'main' ? 'Yes, make it my main email' : 'Yes, remove it'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setAsking(null)}
                    className={plain}
                  >
                    Keep it as it is
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap gap-3">
                {(['main', 'remove'] as const).map((what) => (
                  <button
                    key={what}
                    type="button"
                    disabled={busy}
                    aria-label={
                      what === 'main' ? `Make ${email} the main email` : `Remove ${email}`
                    }
                    onClick={() => {
                      setResult(null);
                      setAsking({ email, what });
                    }}
                    className={plain}
                  >
                    {what === 'main' ? 'Make main email' : 'Remove'}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <FormMessage state={result} />
      <AddEmail
        onStart={() => setResult(null)}
        onAdded={(email) => {
          setResult({ ok: true, message: `${email} was added.` });
          router.refresh();
        }}
      />
    </section>
  );
}

function AddEmail({ onStart, onAdded }: { onStart: () => void; onAdded: (email: string) => void }) {
  const [step, setStep] = useState<'closed' | 'email' | 'code'>('closed');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setStep('closed');
    setEmail('');
    setCode('');
    setError(null);
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const send = () => {
    if (!emailSchema.safeParse(email).success) return setError('Enter a valid email address.');
    void run(async () => {
      await requestEmailCode(createClient(), email);
      setCode('');
      setStep('code');
    });
  };
  const confirm = () => {
    if (!otpSchema.safeParse(code).success)
      return setError('Enter the 6-digit code from the email.');
    void run(async () => {
      await confirmEmailCode(createClient(), email, code);
      onAdded(email.trim().toLowerCase());
      close();
    });
  };

  if (step === 'closed')
    return (
      <button
        type="button"
        onClick={() => {
          onStart();
          setStep('email');
        }}
        className={`${plain} self-start`}
      >
        Add an email
      </button>
    );

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 'email') send();
        else confirm();
      }}
      className={card}
    >
      {step === 'email' ? (
        <Field
          label="Email to add"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      ) : (
        <>
          <p>We sent a 6-digit code to {email.trim()}. It can take a minute.</p>
          <CodeInput value={code} onChange={setCode} autoSubmit />
        </>
      )}
      {error && <FormMessage state={{ ok: false, message: error }} />}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={primary}>
          {step === 'email' ? 'Send a code to it' : 'Add this email'}
        </button>
        {step === 'code' && (
          <button type="button" disabled={busy} onClick={send} className={plain}>
            Send a new code
          </button>
        )}
        <button type="button" disabled={busy} onClick={close} className={plain}>
          Cancel
        </button>
      </div>
    </form>
  );
}
