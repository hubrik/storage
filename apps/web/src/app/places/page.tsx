import { getHomePlan, listOwnPlaces, mayChangeOwnPlaces } from '@storage/api';
import {
  canAddPlace,
  canAddRoom,
  count,
  formatCents,
  mainPlaces,
  ownPlacesIn,
  PLACE_KIND,
  thingsInside,
  thingsLeft,
  usedLine,
  withInside,
  type HomePlan,
} from '@storage/core';
import Link from 'next/link';
import { requireSignedIn } from '@/lib/auth';
import { NewPlaceForm } from './forms';
import { PlaceTree } from './place-tree';

const holds = (things: number) => (things === 0 ? 'Empty' : count(things, 'thing'));

export default async function PlacesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/places');
  if (!customer) return null;
  const [places, on, plan] = await Promise.all([
    listOwnPlaces(supabase, profile.id),
    mayChangeOwnPlaces(supabase, profile.id),
    getHomePlan(supabase, profile.id),
  ]);
  const whole = ownPlacesIn(places, null);
  const main = mainPlaces(places);
  const nested = places.length > main.length;
  const asList = nested && (await searchParams).view === 'list';
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">My places</h1>
        {on && (
          <Link
            href="/places/labels"
            className="flex min-h-11 items-center font-semibold underline"
          >
            Print labels
          </Link>
        )}
      </div>
      <p className="mt-2 text-muted">
        Your garage, basement or anywhere else you keep things. Only you and the people on your team
        can see them.
      </p>
      {!on && (
        <p className="mt-6">
          {whole.length > 0
            ? 'You can look at everything here, but not change it now.'
            : 'This is switched off for your account.'}{' '}
          <Link href="/contact" className="underline">
            Ask us about it
          </Link>
          .
        </p>
      )}
      {on && !plan.unlimited ? (
        <Offer plan={plan} />
      ) : (
        <p className="mt-6">
          {plan.unlimited ? 'Unlimited plan' : 'Free plan'}: {usedLine(plan)}.{' '}
          <Link href="/places/plan" className="underline">
            Your plan
          </Link>
        </p>
      )}
      {nested && (
        <nav aria-label="View" className="mt-6 flex gap-2">
          {[
            { label: 'Overview', href: '/places', on: !asList },
            { label: 'Full list', href: '/places?view=list', on: asList },
          ].map((v) => (
            <Link
              key={v.href}
              href={v.href}
              aria-current={v.on ? 'page' : undefined}
              className={`flex min-h-11 items-center rounded-full border px-4 font-semibold ${v.on ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white'}`}
            >
              {v.label}
            </Link>
          ))}
        </nav>
      )}
      {asList && <PlaceTree places={places} />}
      {whole.length > 0 && !asList && (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {whole.map((p) => {
            // Its floors and areas, each under what it is in.
            const inside = mainPlaces(withInside(places, p.id)).slice(1);
            return (
              <li key={p.id} className="rounded-xl border border-line bg-white p-4">
                <Link href={`/places/${p.id}`} className="block hover:underline">
                  <span className="font-display text-xl font-bold">{p.name}</span>
                  <span className="block text-sm text-muted">
                    {holds(thingsInside(places, p.id))}
                  </span>
                </Link>
                {inside.length > 0 && (
                  <ul className="mt-2 border-t border-line pt-1">
                    {inside.map(({ place, depth }) => (
                      <li
                        key={place.id}
                        className="flex flex-wrap items-center gap-x-3"
                        style={{ paddingLeft: `${depth - 1}rem` }}
                      >
                        <Link
                          href={`/places/${place.id}`}
                          className="flex min-h-11 items-center font-semibold underline"
                        >
                          {place.name}
                        </Link>
                        <span className="text-sm text-muted">
                          {PLACE_KIND[place.kind]} · {holds(thingsInside(places, place.id))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {on && canAddPlace(plan, whole.length) && (
        <section
          aria-labelledby="add"
          className="mt-8 max-w-md rounded-xl border border-line bg-white p-4"
        >
          <h2 id="add" className="mb-3 font-display text-xl font-bold">
            Add a place
          </h2>
          <NewPlaceForm />
        </section>
      )}
    </>
  );
}

/** What the free plan has left, and the one without limits. */
function Offer({ plan }: { plan: HomePlan }) {
  const title =
    thingsLeft(plan) === 0
      ? 'Your free list is full'
      : canAddRoom(plan)
        ? 'Organize your whole home'
        : 'Ready for another area?';
  return (
    <section
      aria-labelledby="offer"
      className="mt-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-xl border border-green bg-green-tint p-5"
    >
      <div className="max-w-2xl">
        <h2 id="offer" className="font-display text-xl font-bold">
          {title}
        </h2>
        <p className="mt-1">Free plan: {usedLine(plan)}.</p>
        <p className="mt-1">
          Unlimited has as many areas and things as you like, for {formatCents(plan.price_cents)} a
          month. Cancel any time.
        </p>
      </div>
      <Link
        href="/places/plan"
        className="flex min-h-11 items-center rounded-xl bg-ink px-4 font-semibold text-white"
      >
        Get Unlimited
      </Link>
    </section>
  );
}
