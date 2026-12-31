'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { blockListing, payHomeSeller } from './actions';

const button =
  'min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold disabled:opacity-60';

/** The buyer said that something is wrong, and we side with the seller. */
export function PaySellerForm({ orderId, title }: { orderId: string; title: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(payHomeSeller, null);
  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="order_id" value={orderId} />
      <button type="submit" disabled={pending} className={button}>
        Pay the seller<span className="sr-only"> of {title}</span>
      </button>
      <FormMessage state={state} />
    </form>
  );
}

/** Out of the shop with a reason, or back in it. */
export function BlockForm({
  itemId,
  title,
  blocked,
}: {
  itemId: string;
  title: string;
  blocked: boolean;
}) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(blockListing, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="item_id" value={itemId} />
      {!blocked && (
        <input
          name="reason"
          required
          maxLength={300}
          placeholder="Why, for its seller"
          aria-label={`Why take ${title} out`}
          className="min-h-10 w-48 rounded-lg border border-line-strong bg-white px-2 text-sm"
        />
      )}
      <button type="submit" disabled={pending} className={button}>
        {blocked ? 'Put it back' : 'Take it out'}
        <span className="sr-only"> ({title})</span>
      </button>
      <FormMessage state={state} />
    </form>
  );
}
