import { count, formatCents, type PublicHomePlan } from '@storage/core';
import Link from 'next/link';
import { mainButton, secondButton } from '@/components/get-app-button';

type Button = { href: string; label: string };

/** What organizing your own home costs. Our storage is priced by itself. */
export function Plans({
  plan,
  buttons,
}: {
  plan: PublicHomePlan;
  /** Null for the team, who have nothing to choose here. */
  buttons: { free: Button; unlimited: Button } | null;
}) {
  const plans = [
    {
      name: 'Free',
      cents: 0,
      points: [
        count(plan.free_rooms, 'room'),
        `Up to ${count(plan.free_things, 'thing')}`,
        'A photo and a place for each one',
      ],
      button: buttons && { ...buttons.free, look: secondButton },
    },
    {
      name: 'Unlimited',
      cents: plan.home_plan_price_cents,
      points: [
        'As many rooms as you like',
        'As many things as you like',
        'All that Free has',
        'Only in British Columbia for now',
      ],
      button: buttons && { ...buttons.unlimited, look: mainButton },
    },
  ];
  return (
    <ul className="grid gap-5 sm:grid-cols-2">
      {plans.map(({ name, cents, points, button }) => (
        <li key={name} className="flex flex-col rounded-xl border border-line-strong bg-white p-8">
          <h3 className="font-display text-2xl font-medium tracking-tight">{name}</h3>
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
          {button && (
            <div className="mt-auto pt-8">
              <Link href={button.href} className={button.look}>
                {button.label}
              </Link>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
