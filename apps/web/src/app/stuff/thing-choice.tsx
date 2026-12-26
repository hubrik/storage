'use client';
import { sellerShare } from '@storage/api';
import { formatCents, parsePrice, priceText } from '@storage/core';
import Link from 'next/link';
import { startTransition, useState, useTransition } from 'react';
import { plain, primary } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { bringThingHome, changeTime, keepThing, sellThing, takeOffSale } from './actions';
import { PriceField } from './price-field';

export type Slot = { id: string; label: string; left: number };
export type Sale = {
  id: string;
  name: string;
  /** `coming`: asked for, not pulled yet. `ready`: on the collection shelf. */
  status: 'stored' | 'for_sale' | 'coming' | 'ready';
  /** Prices to start from, in cents. */
  price: number;
  lowest: number;
  minPrice: number;
  commissionBps: number;
  /** "Bin B-14" */
  place: string | null;
  city: string | null;
  /** " at 601 Front St, Nelson" */
  collectAt: string;
  slots: Slot[];
  /** Its bin, when we can bring that to the door. */
  delivery?: { href: string; bin: string; price: string | null };
  booking?: { id: string; label: string; things: number };
  /** First name of the person whose team they are on. Left out: it is their own. */
  owner?: string;
};

type Run = (action: () => Promise<ActionResult>) => void;
type Part = { thing: Sale; busy: boolean; run: Run };

const box = 'rounded-xl border border-line bg-white p-5';

/** What should happen to a thing: keep it, sell it, or bring it home. */
export function ThingChoice({ thing }: { thing: Sale }) {
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<ActionResult>(null);
  const run: Run = (action) => {
    setMessage(null);
    start(async () => {
      const result = await action();
      // In a transition of its own, so that it shows together with the changed page, not before it.
      startTransition(() => setMessage(result));
    });
  };
  const Part = thing.status === 'coming' || thing.status === 'ready' ? ComingHome : Choose;
  return (
    <section aria-label="What should happen to it" className={box}>
      {/* Starts again once it has changed, so that nothing chosen for before is left. */}
      <Part
        key={`${thing.status} ${thing.price} ${thing.lowest} ${thing.booking?.label}`}
        thing={thing}
        busy={busy}
        run={run}
      />
      <div className="mt-3 empty:hidden">
        <FormMessage state={message} />
      </div>
    </section>
  );
}

function Choose({ thing, busy, run }: Part) {
  const { id, status, minPrice, owner } = thing;
  const [choice, setChoice] = useState<'stored' | 'for_sale' | 'home'>(
    status === 'for_sale' ? 'for_sale' : 'stored',
  );
  const [priceTyped, setPrice] = useState(priceText(Math.max(thing.price, minPrice)));
  const [lowestTyped, setLowest] = useState(
    priceText(Math.max(Math.min(thing.lowest, thing.price), minPrice)),
  );
  const [slot, setSlot] = useState<string>();
  const [asking, setAsking] = useState(false);
  const price = parsePrice(priceTyped, minPrice);
  const lowest = parsePrice(lowestTyped, minPrice);
  const tooHigh = price != null && lowest != null && lowest > price;
  const time = thing.slots.find((s) => s.id === slot);

  const choices = [
    {
      key: 'stored' as const,
      label: 'Keep it stored',
      sub: thing.place ? `Stays in ${thing.place}` : 'Stays in storage',
    },
    { key: 'for_sale' as const, label: 'Sell it', sub: 'We check it, then put it in the shop' },
    {
      key: 'home' as const,
      label: 'Bring it home',
      sub: thing.city ? `Collect it in ${thing.city}` : 'Collect it when it suits you',
    },
  ];

  return (
    <>
      <fieldset disabled={busy}>
        <legend className="font-display text-xl font-bold">What should happen to it?</legend>
        <div className="mt-3 flex flex-col gap-2">
          {choices.map((c) => (
            <label
              key={c.key}
              className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-line-strong px-3 py-2 has-checked:border-green has-checked:bg-green-tint"
            >
              <input
                type="radio"
                name="choice"
                checked={choice === c.key}
                onChange={() => {
                  setChoice(c.key);
                  setAsking(false);
                }}
                className="size-5 shrink-0"
              />
              <span>
                <span className="block font-semibold">{c.label}</span>
                <span className="block text-sm text-muted">{c.sub}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {choice === 'stored' && status === 'for_sale' && (
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => takeOffSale(id))}
          className={`mt-4 ${primary}`}
        >
          Take it off sale
        </button>
      )}

      {choice === 'for_sale' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (price == null || lowest == null || tooHigh) return;
            run(() =>
              sellThing(
                { id, price, lowest },
                status === 'for_sale'
                  ? `The price is ${formatCents(price)} now.`
                  : 'It is up for sale. We check it and take photos, then it goes in the shop.',
              ),
            );
          }}
          className="mt-4 flex flex-col gap-4"
        >
          <div>
            <PriceField
              label={owner ? 'Price' : 'Your price'}
              text={priceTyped}
              onChange={setPrice}
              min={minPrice}
            />
            {price != null && (
              <p className="mt-1 font-semibold text-green">
                {owner ? `${owner} gets` : 'You get'}{' '}
                {formatCents(sellerShare(price, thing.commissionBps))} after the{' '}
                {thing.commissionBps / 100}% selling fee
              </p>
            )}
          </div>
          <div>
            <PriceField
              label="Lowest price you would take"
              text={lowestTyped}
              onChange={setLowest}
              min={minPrice}
            />
            {tooHigh && (
              <p role="alert" className="mt-1 text-sm text-danger">
                This cannot be above the price.
              </p>
            )}
          </div>
          <p className="text-sm text-muted">
            We never sell for less than this.{' '}
            {owner
              ? `The money goes to ${owner}: off their bill first, then to them.`
              : 'Your share comes off your bill first, then goes to you.'}
            {minPrice > 100 &&
              ` We sell things for ${formatCents(minPrice)} or more. Put smaller things together and sell them as one lot.`}
          </p>
          <button
            type="submit"
            disabled={busy || price == null || lowest == null || tooHigh}
            className={`self-start ${primary}`}
          >
            {price == null
              ? 'Type a price first'
              : status === 'for_sale'
                ? `Update price to ${formatCents(price)}`
                : `Sell it for ${formatCents(price)}`}
          </button>
        </form>
      )}

      {choice === 'home' && (
        <div className="mt-4 flex flex-col gap-4">
          <p>Pick a time to collect it{thing.collectAt}. We have it ready for you.</p>
          <SlotPicker
            slots={thing.slots}
            value={slot}
            onChange={(next) => {
              setSlot(next);
              setAsking(false);
            }}
          />
          {asking ? (
            <div role="group" aria-label="Are you sure?" className="flex flex-col gap-3">
              <p>
                <strong>
                  Bring {thing.name} home{time ? ` and collect it ${time.label}` : ''}?
                </strong>{' '}
                {status === 'for_sale' && 'It comes off sale. '}
                {!time && 'You can pick a time to collect it later. '}
                Until we have it ready, you can still keep it stored.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => bringThingHome(id, time?.id))}
                  className={primary}
                >
                  {time ? 'Yes, book it' : 'Yes, bring it home'}
                </button>
                <button type="button" onClick={() => setAsking(false)} className={plain}>
                  Not yet
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAsking(true)}
              className={`self-start ${primary}`}
            >
              {time ? 'Book this time' : 'Bring it home'}
            </button>
          )}
          {thing.delivery && (
            <p>
              Or{' '}
              <Link href={thing.delivery.href} className="font-semibold underline">
                have all of {thing.delivery.bin} delivered
              </Link>
              {thing.delivery.price && ` for ${thing.delivery.price}`}.
            </p>
          )}
        </div>
      )}
    </>
  );
}

function ComingHome({ thing, busy, run }: Part) {
  const { id, status, booking, owner } = thing;
  const [slot, setSlot] = useState<string>();
  const [changing, setChanging] = useState(false);
  return (
    <div className="flex flex-col items-start gap-4">
      <h2 className="font-display text-xl font-bold">
        {status === 'ready' ? 'Ready to collect' : 'Coming home'}
      </h2>
      <p>
        {status === 'ready'
          ? `You can collect it${thing.collectAt}.`
          : `We are getting it ready. You collect it${thing.collectAt}.`}{' '}
        {booking ? (
          <strong>
            {owner ? 'Time' : 'Your time'}: {booking.label}
          </strong>
        ) : (
          'Pick a time to collect it.'
        )}
      </p>
      {(!booking || changing) && (
        <>
          <SlotPicker slots={thing.slots} value={slot} onChange={setSlot} other={!!booking} />
          {booking && booking.things > 1 && (
            <p className="text-sm text-muted">
              This moves all {booking.things} things you are collecting then.
            </p>
          )}
          {slot && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(() => (booking ? changeTime(booking.id, slot) : bringThingHome(id, slot)))
              }
              className={primary}
            >
              {booking ? 'Change to this time' : 'Book this time'}
            </button>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-3">
        {booking && (
          <button
            type="button"
            onClick={() => {
              setSlot(undefined);
              setChanging(!changing);
            }}
            className={plain}
          >
            {changing ? 'Keep my time' : 'Change time'}
          </button>
        )}
        {status === 'coming' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => keepThing(id))}
            className={plain}
          >
            Keep it stored instead
          </button>
        )}
      </div>
    </div>
  );
}

function SlotPicker({
  slots,
  value,
  onChange,
  other,
}: {
  slots: Slot[];
  value?: string;
  onChange: (id: string) => void;
  /** These are the times besides the one already booked. */
  other?: boolean;
}) {
  if (slots.length === 0)
    return (
      <p className="text-muted">
        {other
          ? 'No other times are open right now.'
          : 'No collection times are open yet. We will let you know.'}
      </p>
    );
  return (
    <fieldset className="w-full">
      <legend className="sr-only">Time to collect it</legend>
      <div className="flex flex-col gap-2">
        {slots.map((s) => (
          <label
            key={s.id}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-line-strong px-3 py-1 has-checked:border-green has-checked:bg-green-tint"
          >
            <input
              type="radio"
              name="slot"
              checked={s.id === value}
              disabled={s.left <= 0}
              onChange={() => onChange(s.id)}
              className="size-5 shrink-0"
            />
            <span className="flex-1">{s.label}</span>
            <span className="text-sm text-muted">
              {s.left <= 0 ? 'Full' : `${s.left} ${s.left === 1 ? 'spot' : 'spots'} left`}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
