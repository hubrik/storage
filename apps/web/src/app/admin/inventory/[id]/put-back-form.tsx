'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { putBack } from './actions';

/** For a thing a buyer returned: it has no place and no label until staff put it away. */
export function PutBackForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(putBack, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <p className="text-sm">
        A buyer returned this. Put it in a bin or a spot. In a spot it needs its own new label.
      </p>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Bin or spot label
        <input
          name="container"
          required
          autoComplete="off"
          className="min-h-11 rounded-lg border border-line-strong px-3 font-mono font-normal uppercase"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        New label for the thing (for a spot)
        <input
          name="label"
          autoComplete="off"
          className="min-h-11 rounded-lg border border-line-strong px-3 font-mono font-normal uppercase"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 self-start rounded-lg bg-ink px-4 font-semibold text-white disabled:opacity-60"
      >
        Put back
      </button>
      <FormMessage state={state} />
    </form>
  );
}
