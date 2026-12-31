import {
  getMyHosting,
  hostFormStart,
  hostNeeds,
  listOwnPlaces,
  type HostApplication,
} from '@storage/api';
import { HOST_STATE, placeLine, placesToOffer } from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireSignedIn } from '@/lib/auth';
import { HostApplicationForm, PauseForm, SecondLookForm, WithdrawForm } from './forms';

export const metadata: Metadata = { title: 'Hosting' };

const box = 'flex flex-col gap-3 rounded-xl border border-line bg-white p-5';
const title = 'font-display text-xl font-bold';

/** Offer an area or locker at home to store other people's things, and see how that stands. */
export default async function HostPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/places/host');
  if (!customer) return null;
  const [{ place }, hosting, all] = await Promise.all([
    searchParams,
    getMyHosting(supabase),
    listOwnPlaces(supabase, profile.id),
  ]);
  const { application: a } = hosting;
  const places = placesToOffer(all).map((p) => ({
    id: p.id,
    name: p.name,
    where: placeLine(all, p.parent_id),
  }));
  const start = hostFormStart(hosting);
  const checked = !!a && !['waiting', 'refused'].includes(a.state);
  const form = (
    <HostApplicationForm
      key={`${a?.id} ${checked}`}
      start={a ? start : { ...start, location_id: typeof place === 'string' ? place : '' }}
      places={places}
      suggested={hosting.suggested}
      maxBins={hosting.max_bins}
      applied={!!a}
      checked={checked}
    />
  );
  return (
    <div className="max-w-2xl">
      <nav aria-label="Where this is" className="text-sm">
        <Link href="/places" className="underline">
          My places
        </Link>
      </nav>
      <h1 className="mt-2 font-display text-3xl font-bold">{a ? 'Hosting' : 'Become a host'}</h1>
      <div className="mt-6 flex flex-col gap-6">
        {a ? (
          <>
            <State a={a} />
            <Needs a={a} />
            <section aria-labelledby="yours" className={box}>
              <h2 id="yours" className={title}>
                {a.place_name}
              </h2>
              {form}
            </section>
            <section aria-labelledby="stop" className={box}>
              <h2 id="stop" className={title}>
                {checked ? 'Stop' : 'Changed your mind?'}
              </h2>
              <WithdrawForm host={checked} />
            </section>
          </>
        ) : !hosting.can_apply ? (
          <p className={box}>
            Soon you can store other people’s things in your garage, basement or closet, and be paid
            for it. It is not open yet.
          </p>
        ) : (
          <>
            <HowItWorks />
            {places.length > 0 ? (
              <section aria-labelledby="apply" className={box}>
                <h2 id="apply" className={title}>
                  Apply
                </h2>
                {form}
              </section>
            ) : (
              <p className={box}>
                <span>
                  First{' '}
                  <Link href="/places" className="underline">
                    add the area or locker
                  </Link>{' '}
                  you want to offer to My places.
                </span>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function HowItWorks() {
  return (
    <section aria-labelledby="how" className={box}>
      <h2 id="how" className={title}>
        How it works
      </h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>You offer one area or locker at home that locks, and set your own prices.</li>
        <li>You take in people’s things, label them and put them away.</li>
        <li>
          Before you start we check who you are, your criminal record, and that you may use the
          space for this. We also visit you.
        </li>
        <li>We keep the result of each check and its date, never a copy of your documents.</li>
        <li>The rest of your home stays private. We see only what you write here.</li>
      </ul>
    </section>
  );
}

function State({ a }: { a: HostApplication }) {
  const why =
    a.state === 'refused' ? a.reason : a.state === 'paused_by_us' ? a.team_pause_reason : null;
  return (
    <section aria-labelledby="state" className={box}>
      <h2 id="state" className={title}>
        {HOST_STATE[a.state].title}
      </h2>
      <p>{HOST_STATE[a.state].words}</p>
      {why && <p className="whitespace-pre-line rounded-lg bg-sale-tint p-3">{why}</p>}
      {a.state === 'refused' && <SecondLookForm />}
      {(a.state === 'ready' || a.host_paused_at) && a.state !== 'refused' && (
        <PauseForm key={a.host_paused_at} paused={!!a.host_paused_at} />
      )}
    </section>
  );
}

function Needs({ a }: { a: HostApplication }) {
  return (
    <section aria-labelledby="needs" className={box}>
      <h2 id="needs" className={title}>
        What we check
      </h2>
      <ul className="divide-y divide-line">
        {hostNeeds(a).map((n) => (
          <li key={n.need} className="flex gap-3 py-2">
            <span aria-hidden className={n.done ? 'text-green' : 'text-muted'}>
              {n.done ? '✓' : '○'}
            </span>
            <span>
              <span className="block font-semibold">
                {n.name}
                <span className="sr-only">{n.done ? ': done' : ': still needed'}</span>
              </span>
              <span className="block text-sm text-muted">{n.detail}</span>
              {n.need === 'bank' && !n.done && (
                <Link href="/money" className="text-sm font-semibold underline">
                  Open Money
                </Link>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
