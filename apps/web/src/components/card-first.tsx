import type { StripeReturn } from '@storage/api';
import { CardButton } from './card-button';
import { RefreshSoon } from './refresh-soon';

/** Before the first thing that costs money: a card for the monthly bill. */
export function CardFirst({
  from,
  saved,
}: {
  from: StripeReturn;
  /** Back from Stripe, which has yet to tell us about the card. */
  saved: boolean;
}) {
  return (
    <section className="mt-6 rounded-xl border border-line bg-white p-5">
      <h2 className="font-display text-xl font-bold">First, a card for your bill</h2>
      {saved ? (
        <>
          <RefreshSoon />
          <p role="status" className="mt-2">
            Waiting for Stripe to tell us about your card. This page goes on by itself. If it stays
            like this for more than a minute, add the card again.
          </p>
        </>
      ) : (
        <p className="mt-2">
          Nothing is charged now. On the first of each month we charge what your sales do not cover.
        </p>
      )}
      <CardButton from={from} change={saved} />
    </section>
  );
}
