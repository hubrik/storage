'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { sayAdult } from './actions';

export function AdultForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(sayAdult, null);
  return (
    <form action={action} className="mt-6 flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" name="adult" className="size-5 shrink-0" />
        <span>I am 19 or older</span>
      </label>
      <FormMessage state={state} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-12 rounded-xl bg-ink px-4 font-semibold text-white disabled:opacity-60"
      >
        Continue
      </button>
    </form>
  );
}
