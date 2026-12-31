'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { cancel } from './actions';

export function CancelOrderForm({
  orderId,
  title,
  takeBack = false,
  fromHome = false,
}: {
  orderId: string;
  title: string;
  /** A collected order inside its return window: the buyer brings the thing back. */
  takeBack?: boolean;
  /** Its owner sends it: it does not go back on sale by itself. */
  fromHome?: boolean;
}) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(cancel, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="order_id" value={orderId} />
      <input type="hidden" name="take_back" value={takeBack ? 'yes' : 'no'} />
      <input type="hidden" name="from_home" value={fromHome ? 'yes' : 'no'} />
      <label className="sr-only" htmlFor={`reason-${orderId}`}>
        {takeBack ? 'Why the buyer returned' : 'Why cancel the order for'} {title}
      </label>
      <input
        id={`reason-${orderId}`}
        name="reason"
        required
        placeholder="Why"
        className="min-h-10 w-40 rounded-lg border border-line-strong bg-white px-2 text-sm"
      />
      <button
        type="submit"
        disabled={pending}
        className="min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold text-danger disabled:opacity-60"
      >
        {takeBack ? 'Take back and refund' : 'Cancel and refund'}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
