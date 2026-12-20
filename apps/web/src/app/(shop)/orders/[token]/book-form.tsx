'use client';
import { useActionState } from 'react';
import { bookTime, type BookState } from './actions';

export function BookForm({
  token,
  slots,
  current,
}: {
  token: string;
  slots: { id: string; label: string }[];
  current?: string;
}) {
  const [state, action, pending] = useActionState<BookState, FormData>(bookTime, null);
  return (
    <form action={action} className="mt-4 space-y-3">
      <input type="hidden" name="token" value={token} />
      <fieldset className="space-y-2">
        <legend className="font-semibold">
          {current ? 'Change your time' : 'Pick a time to collect it'}
        </legend>
        {slots.map((s) => (
          <label
            key={s.id}
            className="flex min-h-12 items-center gap-3 rounded-lg border border-line-strong bg-white px-3"
          >
            <input
              type="radio"
              name="window_id"
              value={s.id}
              required
              defaultChecked={s.id === current}
              className="size-5"
            />
            {s.label}
          </label>
        ))}
      </fieldset>
      <button
        type="submit"
        disabled={pending}
        className="min-h-12 rounded-xl bg-green px-6 font-semibold text-white hover:bg-green-dark disabled:opacity-60"
      >
        {current ? 'Change time' : 'Book this time'}
      </button>
      {state && (
        <p role={state.ok ? 'status' : 'alert'} className={state.ok ? 'text-green' : 'text-danger'}>
          {state.message}
        </p>
      )}
    </form>
  );
}
