'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { createBatch } from './actions';

export function BatchForm() {
  const [state, action, pending] = useActionState<
    (ActionResult & { batchId?: string }) | null,
    FormData
  >(createBatch, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Number of labels
        <input
          name="count"
          type="number"
          min={1}
          max={500}
          defaultValue={40}
          className="min-h-11 w-32 rounded-lg border border-line-strong bg-white px-3 font-normal"
        />
      </label>
      <button
        disabled={pending}
        className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white disabled:opacity-60"
      >
        {pending ? 'Making…' : 'Make labels'}
      </button>
      <FormMessage state={state} />
      {state?.batchId && (
        <span className="flex gap-3 text-sm">
          <a
            className="font-semibold underline"
            href={`/admin/labels/pdf?batch=${state.batchId}&layout=thermal`}
          >
            Print on 2-inch labels
          </a>
          <a className="underline" href={`/admin/labels/pdf?batch=${state.batchId}&layout=sheet`}>
            Print on Letter sheets
          </a>
        </span>
      )}
    </form>
  );
}
