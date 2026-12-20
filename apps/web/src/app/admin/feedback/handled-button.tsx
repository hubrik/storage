'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { markHandled } from './actions';

export function HandledButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(markHandled, null);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold disabled:opacity-60"
      >
        Mark handled
      </button>
      <FormMessage state={state} />
    </form>
  );
}
