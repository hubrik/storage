'use client';
import { startTransition, useActionState, type InputHTMLAttributes, type ReactNode } from 'react';
import { control, danger, plain, primary } from './button-styles';
import { FormMessage, type ActionResult } from './form-message';

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export { control, danger, plain, primary };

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
