import { formatCents } from '@storage/core';

// Organizing at home is switched on for a few customers only, and nobody can subscribe yet. When both
// open to everyone, take "Coming soon" off here and off the first step on the home page, give each
// plan its button, and read the price and limits from Settings.
const PLANS = [
  {
    name: 'Free',
    cents: 0,
    points: ['One room', 'Up to 50 things', 'A photo and a place for each one'],
  },
  {
    name: 'Unlimited',
    cents: 1500,
    points: ['As many rooms as you like', 'As many things as you like', 'All that Free has'],
  },
];

export function ComingSoon() {
  return (
    <span className="inline-flex items-center rounded-full bg-green-tint px-3 py-1 text-sm font-medium tracking-normal text-green-dark">
      Coming soon
    </span>
  );
}

/** What organizing your own home will cost. Our storage is priced by itself. */
export function Plans() {
  return (
    <ul className="grid gap-5 sm:grid-cols-2">
      {PLANS.map(({ name, cents, points }) => (
        <li key={name} className="rounded-xl border border-line-strong bg-white p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-2xl font-medium tracking-tight">{name}</h3>
            <ComingSoon />
          </div>
          <p className="mt-5 text-lg">
            <strong className="font-display text-6xl font-medium tracking-[-0.045em]">
              {formatCents(cents)}
            </strong>{' '}
            a month
          </p>
          <ul className="mt-6 space-y-3 text-lg text-ink-soft">
            {points.map((point) => (
              <li key={point} className="flex gap-3">
                <svg
                  viewBox="0 0 24 24"
                  className="mt-0.5 size-6 shrink-0 text-green"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                {point}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
