import {
  getHomePlan,
  getMyHosting,
  getSiteMap,
  listOwnPlaces,
  mayChangeOwnPlaces,
  whoseTitle,
} from '@storage/api';
import {
  canAddPlace,
  canAddRoom,
  count,
  formatCents,
  HOST_STATE,
  mainPlaces,
  ownPlacesIn,
  PLACE_KIND,
  thingsInside,
  thingsLeft,
  usedLine,
  wayTo,
  withInside,
  withMap,
  type HomePlan,
} from '@storage/core';
import Link from 'next/link';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose } from '@/lib/whose';
import { NewPlaceForm } from './forms';
import { PlaceMaps } from './place-maps';
import { PlaceTree } from './place-tree';

const holds = (things: number) => (things === 0 ? 'Empty' : count(things, 'thing'));

export default async function PlacesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/places');
  if (!customer) return null;
  const params = await searchParams;
  const whose = await loadWhose(supabase, profile.id, params.of);
  const { ownerId, team, current, mine, canManage } = whose;
  const [all, on, plan, hosting] = await Promise.all([
    listOwnPlaces(supabase, ownerId),
    // Of someone else's account that cannot be read. The database checks when something is changed.
    team ? true : mayChangeOwnPlaces(supabase, ownerId),
    getHomePlan(supabase, ownerId),
    team ? null : getMyHosting(supabase),
  ]);
  // A room of the team's in someone's own home is in the team's list, and the other way around.
  const places =
    current.shared === undefined ? all : all.filter((p) => p.shared === current.shared);
  const canAdd =
    on &&
    canManage &&
    (current.everything || current.team !== null) &&
    // The plan counts all of the account, not only what is in this list.
    canAddPlace(plan, all.filter((p) => p.kind === 'site').length);
  const viewLink = (view?: string, place?: string) => {
    const link = new URLSearchParams({
      ...(whose.of && { of: whose.of }),
      ...(view && { view }),
      ...(place && { place }),
    });
    return link.size > 0 ? `/places?${link}` : '/places';
  };
  const whole = ownPlacesIn(places, null);
  const main = mainPlaces(places);
  const nested = places.length > main.length;
  const asList = nested && params.view === 'list';
  const drawable = withMap(places, all);
  const asMap = drawable.length > 0 && params.view === 'map';
  // The fullest one first: most likely their home.
  const [fullest] = [...drawable].sort((a, b) => thingsInside(all, b.id) - thingsInside(all, a.id));
  const onView = drawable.find((p) => p.id === params.place) ?? fullest;
  const map = asMap && onView ? await getSiteMap(supabase, wayTo(all, onView.id)[0]!.id) : [];
  const room = map.find((p) => p.id === onView?.id);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">{whoseTitle(current, 'places')}</h1>
        {on && !team && (
          <Link
            href="/places/labels"
            className="flex min-h-11 items-center font-semibold underline"
          >
            Print labels
          </Link>
        )}
      </div>
      <WhoseThings href="/places" whose={whose} />
      <p className="mt-3 text-muted">
        {current.team !== null
          ? 'Shared spaces. They belong to the team, and everyone on it sees what is there.'
          : team
            ? `What ${team.owner_name} lets you see of their own places.`
            : 'Your garage, basement or anywhere else you keep things. Only you see them, and the people on your team you let see everything. To share one, open it and make it a shared space.'}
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
      {team ? null : on && !plan.unlimited ? (
        <Offer plan={plan} />
      ) : (
        <p className="mt-6">
          {plan.unlimited ? 'Unlimited plan' : 'Free plan'}: {usedLine(plan)}.{' '}
          <Link href="/places/plan" className="underline">
            Your plan
          </Link>
        </p>
      )}
      {(hosting?.application || hosting?.can_apply) && (
        <p className="mt-3">
          <Link href="/places/host" className="font-semibold underline">
            {hosting.application ? 'Hosting' : 'Become a host'}
          </Link>
          <span className="text-muted">
            {hosting.application
              ? `: ${HOST_STATE[hosting.application.state].title.toLowerCase()}`
              : ': be paid to store other people’s things at home'}
          </span>
        </p>
      )}
      {(nested || drawable.length > 0) && (
        <nav aria-label="View" className="mt-6 flex gap-2">
          {[
            { label: 'Overview', href: viewLink(), on: !asList && !asMap },
            ...(nested ? [{ label: 'Full list', href: viewLink('list'), on: asList }] : []),
            ...(drawable.length > 0 ? [{ label: 'Map', href: viewLink('map'), on: asMap }] : []),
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
      {places.length === 0 && (all.length > 0 || team) && (
        <p className="mt-6 rounded-xl border border-line bg-white p-8 text-center text-muted">
          {team
            ? 'Nothing to show here yet.'
            : 'Nothing here is only yours. What you share is with the team.'}
        </p>
      )}
      {asList && <PlaceTree places={places} />}
      {asMap && drawable.length > 1 && (
        <nav aria-label="Which place" className="mt-4 flex flex-wrap gap-2">
          {drawable.map((p) => (
            <Link
              key={p.id}
              href={viewLink('map', p.id)}
              aria-current={p === onView ? 'page' : undefined}
              className={`flex min-h-11 items-center rounded-full border px-4 font-semibold ${p === onView ? 'border-green bg-green-tint' : 'border-line-strong bg-white'}`}
            >
              {p.name}
            </Link>
          ))}
        </nav>
      )}
      {room && <PlaceMaps map={map} places={all} room={room} />}
      {whole.length > 0 && !asList && !asMap && (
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
      {canAdd && (
        <section
          aria-labelledby="add"
          className="mt-8 max-w-md rounded-xl border border-line bg-white p-4"
        >
          <h2 id="add" className="mb-3 font-display text-xl font-bold">
            Add a place
          </h2>
          <NewPlaceForm
            key={current.key}
            ownerId={team?.owner_id}
            shared={current.team !== null}
            team={!team && (mine.shared || mine.name) ? (mine.name ?? 'My team') : undefined}
          />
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
