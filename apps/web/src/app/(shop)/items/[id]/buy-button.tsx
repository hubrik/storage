'use client';
import { useActionState } from 'react';
import { buy, type BuyState } from './actions';

export function BuyButton({ itemId, price }: { itemId: string; price: string }) {
  const [state, action, pending] = useActionState<BuyState, FormData>(buy, null);
  return (
    <form action={action} className="mt-6">
      <input type="hidden" name="item_id" value={itemId} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-12 w-full rounded-xl bg-green px-6 text-lg font-semibold text-white hover:bg-green-dark disabled:opacity-60 sm:w-auto"
      >
        {pending ? 'Opening checkout…' : `Buy for ${price}`}
      </button>
      {state?.message && (
        <p role="alert" className="mt-3 text-danger">
          {state.message}
        </p>
      )}
    </form>
  );
}
