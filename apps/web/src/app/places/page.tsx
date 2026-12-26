import { getHomePlan, listOwnPlaces, mayChangeOwnPlaces } from '@storage/api';
import { canAddPlace, ownPlacesIn, thingsInside, usedLine } from '@storage/core';
import Link from 'next/link';
import { requireSignedIn } from '@/lib/auth';
import { NewPlaceForm } from './forms';

export default async function PlacesPage() {
  const { supabase, profile, customer } = await requireSignedIn('/places');
  if (!customer) return null;
  const [places, on, plan] = await Promise.all([
    listOwnPlaces(supabase, profile.id),
    mayChangeOwnPlaces(supabase, profile.id),
    getHomePlan(supabase, profile.id),
  ]);
  const whole = ownPlacesIn(places, null);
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
      <p className="mt-6">
        {plan.unlimited ? 'Unlimited plan' : 'Free plan'}: {usedLine(plan)}.{' '}
        <Link href="/places/plan" className="underline">
          {plan.unlimited ? 'Your plan' : 'Get more room'}
        </Link>
      </p>
      {whole.length > 0 && (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {whole.map((p) => {
            const things = thingsInside(places, p.id);
            return (
              <li key={p.id}>
                <Link
                  href={`/places/${p.id}`}
                  className="block rounded-xl border border-line bg-white p-4 hover:border-ink"
                >
                  <span className="font-display text-xl font-bold">{p.name}</span>
                  <span className="block text-sm text-muted">
                    {things === 0 ? 'Empty' : `${things} ${things === 1 ? 'thing' : 'things'}`}
                  </span>
                </Link>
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
