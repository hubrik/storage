'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { cancel } from './actions';

export function CancelOrderForm({ orderId, title }: { orderId: string; title: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(cancel, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="order_id" value={orderId} />
      <label className="sr-only" htmlFor={`reason-${orderId}`}>
        Why cancel the order for {title}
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
        Cancel and refund
      </button>
      <FormMessage state={state} />
    </form>
  );
}
