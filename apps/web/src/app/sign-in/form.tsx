'use client';
import { useActionState, useState } from 'react';
import { CodeInput } from '@/components/code-input';
import { signInAction, type SignInState } from './actions';

export function SignInForm({ next, notice }: { next: string; notice?: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signInAction, {
    step: 'email',
    email: '',
    next,
  });
  const [code, setCode] = useState('');

  return (
    <form action={action} className="mt-6 flex flex-col gap-4">
      <input type="hidden" name="next" value={state.next} />
      {notice && <p className="rounded-xl bg-sale-tint p-3 text-sm">{notice}</p>}
      {state.step === 'email' ? (
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state.email}
            className="min-h-12 rounded-xl border border-line-strong bg-white px-3 text-base font-normal"
          />
        </label>
      ) : (
        <>
          <p className="text-sm text-muted">We sent a 6-digit code to {state.email}.</p>
          <CodeInput value={code} onChange={setCode} autoSubmit />
        </>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="min-h-12 rounded-xl bg-ink px-4 font-semibold text-white disabled:opacity-60"
      >
        {pending ? 'Working…' : state.step === 'email' ? 'Send me a code' : 'Sign in'}
      </button>
    </form>
  );
}
