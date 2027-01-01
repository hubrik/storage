import type { StripeReturn } from '@storage/api';
import { CardButton } from './card-button';
import { RefreshSoon } from './refresh-soon';

/** Before the first thing that costs money: a card for the monthly bill. */
export function CardFirst({
  from,
  saved,
  children = 'Nothing is charged now. On the first of each month we charge what your sales do not cover.',
}: {
  from: StripeReturn;
  /** Back from Stripe, which has yet to tell us about the card. */
  saved: boolean;
  /** When it is charged, when that is not the monthly bill. */
  children?: string;
}) {
  return (
    <section className="mt-6 rounded-xl border border-line bg-white p-5">
      <h2 className="font-display text-xl font-bold">First, a card</h2>
      {saved ? (
        <>
          <RefreshSoon />
          <p role="status" className="mt-2">
            Waiting for Stripe to tell us about your card. This page goes on by itself. If it stays
            like this for more than a minute, add the card again.
          </p>
        </>
      ) : (
        <p className="mt-2">{children}</p>
      )}
      <CardButton from={from} change={saved} />
    </section>
  );
}
