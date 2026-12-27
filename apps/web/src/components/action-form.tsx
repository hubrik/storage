'use client';
import { startTransition, useActionState, type InputHTMLAttributes, type ReactNode } from 'react';
import { FormMessage, type ActionResult } from './form-message';

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export const control = 'min-h-11 rounded-lg border bg-white px-3 font-normal';
export const primary =
  'min-h-11 rounded-xl bg-ink px-4 font-semibold text-white disabled:opacity-60';
export const plain =
  'min-h-11 rounded-xl border border-field bg-white px-4 font-semibold disabled:opacity-60';
export const danger =
  'min-h-11 rounded-xl bg-danger px-4 font-semibold text-white disabled:opacity-60';

/** A form that keeps what was typed when the server refuses it. */
export function ActionForm({
  action,
  children,
  submit,
  buttonClass = primary,
  extra,
}: {
  action: Action;
  children?: ReactNode;
  submit: string;
  buttonClass?: string;
  extra?: ReactNode;
}) {
  const [state, run, pending] = useActionState<ActionResult, FormData>(action, null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => run(data));
      }}
      className="flex flex-col gap-4"
    >
      {children}
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className={buttonClass}>
          {submit}
        </button>
        {extra}
      </div>
    </form>
  );
}

export function Field({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input {...props} className={control} />
    </label>
  );
}
