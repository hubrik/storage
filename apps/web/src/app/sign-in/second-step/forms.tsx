'use client';
import { useActionState, useState } from 'react';
import { ActionForm, plain, primary } from '@/components/action-form';
import { CodeInput } from '@/components/code-input';
import { enterAction, removeAction, setUpAction, type SetUpState } from './actions';

function ErrorLine({ text }: { text?: string }) {
  return text ? (
    <p role="alert" className="text-sm text-danger">
      {text}
    </p>
  ) : null;
}

export function EnterForm() {
  const [state, action, pending] = useActionState<SetUpState, FormData>(enterAction, {});
  const [code, setCode] = useState('');
  return (
    <form action={action} className="flex flex-col gap-4">
      <CodeInput value={code} onChange={setCode} autoSubmit />
      <ErrorLine text={state.error} />
      <button type="submit" disabled={pending} className={primary}>
        {pending ? 'Checking…' : 'Continue'}
      </button>
    </form>
  );
}

export function SetUpForm({ start }: { start: string }) {
  const [state, action, pending] = useActionState<SetUpState, FormData>(setUpAction, {});
  const [code, setCode] = useState('');
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.adding && (
        <>
          <p>
            In the authenticator app, choose to add an account and scan this. Then type the 6-digit
            code that the app shows.
          </p>
          {/* A picture made by the sign-in server, not a file. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={state.adding.qr}
            alt="QR code for your authenticator app"
            className="size-48 rounded-xl border border-line bg-white p-2"
          />
          <details>
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">
              I cannot scan it
            </summary>
            <p className="text-sm">
              Type this key into the app instead:{' '}
              <span className="font-mono break-all select-all">{state.adding.secret}</span>
            </p>
          </details>
          <CodeInput value={code} onChange={setCode} autoSubmit />
        </>
      )}
      <ErrorLine text={state.error} />
      <button type="submit" disabled={pending} className={primary}>
        {pending ? 'Working…' : state.adding ? 'Turn it on' : start}
      </button>
    </form>
  );
}

export function RemoveForm({ id }: { id: string }) {
  return (
    <ActionForm action={removeAction} submit="Remove" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}
