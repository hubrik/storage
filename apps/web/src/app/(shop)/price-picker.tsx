'use client';

import {
  formatCents,
  keepingCost,
  ownerShare,
  type KeptIn,
  type PublicPrices,
} from '@storage/core';
import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import bike from './pictures/bike.webp';
import books from './pictures/books.webp';
import chair from './pictures/chair.webp';
import guitar from './pictures/guitar.webp';
import skis from './pictures/skis.webp';
import tent from './pictures/tent.webp';

type Thing = { name: string; keptIn: KeptIn; picture: StaticImageData };

const THINGS: Thing[] = [
  { name: 'Box of books', keptIn: 'bin', picture: books },
  { name: 'Tent', keptIn: 'bin', picture: tent },
  { name: 'Skis', keptIn: 'shelf', picture: skis },
  { name: 'Guitar', keptIn: 'shelf', picture: guitar },
  { name: 'Child’s bike', keptIn: 'shelf', picture: bike },
  { name: 'Armchair', keptIn: 'spot', picture: chair },
];

const NOTES: Record<KeptIn, string> = {
  bin: 'Fills a bin',
  shelf: 'A place on a shelf',
  spot: 'A place on the floor',
};

const some = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** Tap a few things to see about what keeping them costs. */
export function PricePicker({
  prices,
  pickup,
  action,
}: {
  prices: PublicPrices;
  /** One price for a trip, however many bins. Null when no place has one. */
  pickup: { city: string; cents: number } | null;
  /** The button under the sum, with its look. */
  action: { href: string; label: string; look: string };
}) {
  const [picked, setPicked] = useState<readonly string[]>(['Box of books', 'Tent', 'Skis']);
  const count = { bin: 0, shelf: 0, spot: 0 };
  for (const t of THINGS) if (picked.includes(t.name)) count[t.keptIn]++;
  const cost = keepingCost(count, prices);
  const lines = [
    { n: count.bin, name: some(count.bin, 'bin', 'bins'), cost: cost.bin },
    {
      n: count.shelf,
      name: some(count.shelf, 'thing on a shelf', 'things on a shelf'),
      cost: cost.shelf,
    },
    { n: count.spot, name: some(count.spot, 'large thing', 'large things'), cost: cost.spot },
    { n: picked.length, name: 'Packing and labels, once', cost: cost.once },
    {
      n: pickup ? picked.length : 0,
      name: `One pickup in ${pickup?.city}`,
      cost: pickup?.cents ?? 0,
    },
  ].filter((line) => line.n > 0);
  return (
    <div className="mt-10 grid gap-8 lg:grid-cols-[2fr_1fr]">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {THINGS.map(({ name, keptIn, picture }) => {
          const on = picked.includes(name);
          return (
            <li key={name}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(on ? picked.filter((p) => p !== name) : [...picked, name])}
                className={`relative flex size-full flex-col overflow-hidden rounded-xl border-3 bg-white pb-4 text-left text-ink ${on ? 'border-ink' : 'border-line-strong hover:border-field'}`}
              >
                <Image
                  src={picture}
                  alt=""
                  sizes="(min-width: 64rem) 14rem, (min-width: 40rem) 33vw, 50vw"
                  className="aspect-[1.15/1] w-full object-cover"
                />
                <span className="px-4 pt-3 text-lg font-medium">{name}</span>
                <span className="px-4 text-ink-soft">{NOTES[keptIn]}</span>
                {on && (
                  <span
                    aria-hidden="true"
                    className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full bg-pine text-ivory"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="size-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-col justify-between gap-8 rounded-xl bg-pine p-8 text-ivory [&_:focus-visible]:outline-ivory">
        <div>
          <p aria-live="polite" aria-atomic="true" className="text-lg">
            About{' '}
            <strong className="my-2 block font-display text-7xl font-medium tracking-[-0.045em]">
              {formatCents(cost.monthly)}
            </strong>{' '}
            a month
          </p>
          <dl className="mt-6 grid grid-cols-[1fr_auto] gap-x-4 gap-y-3 text-lg">
            {lines.map(({ name, cost: amount }) => (
              <div key={name} className="contents">
                <dt>{name}</dt>
                <dd>{formatCents(amount)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <Link href={action.href} className={action.look}>
            {action.label}
          </Link>
          <p className="mt-4">
            Sell something and you keep {ownerShare(prices)} of the price. It can pay for the rest.
          </p>
        </div>
      </div>
    </div>
  );
}
