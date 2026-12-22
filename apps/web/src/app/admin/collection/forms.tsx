'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { addWindow, removeWindow } from './actions';

const input = 'min-h-10 rounded-lg border border-line-strong bg-white px-2 text-sm';
const button =
  'min-h-10 rounded-lg bg-ink px-3 text-sm font-semibold text-white disabled:opacity-60';

export function AddWindowForm({ siteId, defaultDate }: { siteId: string; defaultDate: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(addWindow, null);
  return (
    <form
      action={action}
      className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4"
    >
      <input type="hidden" name="site" value={siteId} />
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Day
        <input type="date" name="date" defaultValue={defaultDate} required className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        From
        <input type="time" name="start" defaultValue="10:00" required className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        To
        <input type="time" name="end" defaultValue="12:00" required className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Bookings
        <input
          type="number"
          name="capacity"
          defaultValue={6}
          min={1}
          max={500}
          required
          className={`${input} w-24`}
        />
      </label>
      <button type="submit" disabled={pending} className={button}>
        Add collection time
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function RemoveWindowForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(removeWindow, null);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-10 text-sm text-danger underline disabled:opacity-60"
      >
        Remove
      </button>
      <FormMessage state={state} />
    </form>
  );
}
