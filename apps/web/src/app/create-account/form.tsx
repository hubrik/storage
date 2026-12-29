'use client';
import { useActionState, useState } from 'react';
import { CodeInput } from '@/components/code-input';
import { createAccountAction, type CreateState } from './actions';

const field = 'min-h-12 rounded-xl border border-line-strong bg-white px-3 text-base font-normal';

export function CreateAccountForm() {
  const [state, action, pending] = useActionState<CreateState, FormData>(createAccountAction, {
    step: 'details',
    name: '',
    email: '',
    adult: false,
  });
  const [code, setCode] = useState('');

  return (
    <form action={action} className="mt-6 flex flex-col gap-4">
      {state.step === 'details' ? (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Name
            <input
              name="name"
              autoComplete="name"
              maxLength={120}
              required
              defaultValue={state.name}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              defaultValue={state.email}
              className={field}
            />
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              name="adult"
              defaultChecked={state.adult}
              className="size-5 shrink-0"
            />
            <span>I am 19 or older</span>
          </label>
        </>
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
        {pending ? 'Working…' : state.step === 'details' ? 'Send me a code' : 'Create my account'}
      </button>
      {state.step === 'code' && (
        <button
          name="again"
          value="yes"
          formNoValidate
          disabled={pending}
          className="min-h-11 font-semibold underline disabled:opacity-60"
        >
          Send a new code
        </button>
      )}
    </form>
  );
}
