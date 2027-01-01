import {
  getHostWork,
  getMyHosting,
  getMyHostMoney,
  helperLine,
  hostFormStart,
  hostNeeds,
  hostPhotoUrls,
  listOwnPlaces,
  type HostApplication,
  type HostMoney,
  type StorageClient,
} from '@storage/api';
import {
  bringLine,
  count,
  HOST_STATE,
  hostShareLine,
  hostVisitLine,
  isLive,
  leavingLine,
  placeRows,
  placesToOffer,
  ratingLine,
  stop,
  visitWhen,
} from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { BankButton } from '@/components/bank-button';
import { HostEarnings } from '@/components/host-money';
import { requireSignedIn } from '@/lib/auth';
import {
  AddHelperForm,
  AnswerForm,
  HostApplicationForm,
  ListingForm,
  PauseForm,
  RemoveHelperForm,
  SecondLookForm,
  StopForm,
  TimesForm,
  WithdrawForm,
} from './forms';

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
  const [{ place, payouts: bankCame }, hosting, all, money] = await Promise.all([
    searchParams,
    getMyHosting(supabase),
    listOwnPlaces(supabase, profile.id),
    getMyHostMoney(supabase),
  ]);
  const { application: a } = hosting;
  const places = placeRows(all, placesToOffer(all));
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
            <Visits db={supabase} id={a.id} />
            <State a={a} />
            {bankCame === 'done' && a.missing.includes('bank') && (
              <p role="status" className={box}>
                Stripe is checking your bank details. If it still says it is needed in a few
                minutes, press the button again.
              </p>
            )}
            <Needs a={a} />
            {a.state !== 'refused' && <Earned money={money} />}
            {a.state !== 'refused' && <Work a={a} />}
            {a.state !== 'refused' && (
              <section aria-labelledby="opening" className={box}>
                <h2 id="opening" className={title}>
                  Opening times
                </h2>
                <p>
                  When people can bring and collect things. Leave a day empty when you are closed.
                </p>
                <TimesForm opening={a.opening} />
              </section>
            )}
            {a.state !== 'refused' && <Listing a={a} />}
            {a.state !== 'refused' && <Helpers a={a} />}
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
            <HowItWorks shareBps={money.share_bps} />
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

function HowItWorks({ shareBps }: { shareBps: number }) {
  return (
    <section aria-labelledby="how" className={box}>
      <h2 id="how" className={title}>
        How it works
      </h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>You offer one area or locker at home that locks, and set your own prices.</li>
        <li>You take in people’s things, label them and put them away.</li>
        <li>{hostShareLine(shareBps)} We charge people’s cards and send you your part.</li>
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

/** What came in from the people who store with them. */
function Earned({ money }: { money: HostMoney }) {
  return (
    <section aria-labelledby="earned" className={box}>
      <h2 id="earned" className={title}>
        What you earn
      </h2>
      <p>{hostShareLine(money.share_bps)} Stripe sends it to your bank account.</p>
      {money.payments.length > 0 ? (
        <HostEarnings payments={money.payments} />
      ) : (
        <p className="text-muted">
          Nothing yet. The first payment comes when you both confirm what came in.
        </p>
      )}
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

function Work({ a }: { a: HostApplication }) {
  return (
    <section aria-labelledby="work" className={box}>
      <h2 id="work" className={title}>
        Your work
      </h2>
      <p>
        You take things in with the STOR.IST Staff app on your phone. Sign in there with the same
        email. It starts with {a.trained_at ? 'the people who store with you' : 'a short training'}.
      </p>
      <p className="text-sm text-muted">
        {a.trained_at ? 'Training read. ' : 'Training not read yet. '}
        In use: {a.bins_used} of {a.bins_max} bins and {a.large_used} of {a.large_max} large things.
      </p>
    </section>
  );
}

function Listing({ a }: { a: HostApplication }) {
  return (
    <section aria-labelledby="listing" className={box}>
      <h2 id="listing" className={title}>
        What people read
      </h2>
      <p>
        {a.listed
          ? 'People can find your space. They see this, your first name, your times and your prices.'
          : 'People find your space once you are approved, and this and your opening times are filled in.'}{' '}
        They get the address after you say yes.
      </p>
      <ListingForm area={a.area ?? ''} intro={a.intro ?? ''} />
    </section>
  );
}

/** Who wants to come, to answer, and who comes. The visit itself is in the staff app. */
async function Visits({ db, id }: { db: StorageClient; id: string }) {
  const place = (await getHostWork(db)).find((w) => w.id === id);
  const live = (place?.visits ?? []).filter((v) => isLive(v.status));
  if (!place) return null;
  const asked = await Promise.all(
    live
      .filter((v) => v.status === 'asked')
      .map(async (v) => ({
        ...v,
        // The words are enough to answer when the photos do not load.
        urls: await hostPhotoUrls(db, v.photos).catch(() => []),
      })),
  );
  const planned = live.filter((v) => v.status !== 'asked');
  const stores = place.stays.length > 0;
  return (
    <>
      {place.move_outs.map((m) => (
        <section key={String(m.practice)} aria-label="Everything leaves" className={box}>
          <h2 className={title}>Everything leaves your space</h2>
          <p>
            {leavingLine(m.collect_by)} {m.practice && 'This is a practice. '}People collect their
            things, and we come and get the rest.
          </p>
        </section>
      ))}
      {place.checks.map((c) => (
        <section key={c.id} aria-label="Surprise check" className={box}>
          <h2 className={title}>{c.missed ? 'You missed a surprise check' : 'A surprise check'}</h2>
          <p>
            Open the STOR.IST Staff app and take a photo of {count(c.bins.length, 'closed bin')}.{' '}
            {c.missed
              ? 'You can still do it, and then we look at it.'
              : stop(`You have until ${visitWhen(c.due_at, place.timezone)}`)}
          </p>
        </section>
      ))}
      {asked.length > 0 && (
        <section aria-labelledby="asked" className={box}>
          <h2 id="asked" className={title}>
            Wants to store with you
          </h2>
          <ul className="flex flex-col gap-6">
            {asked.map((v) => (
              <li key={v.id} className="flex flex-col gap-3">
                <p className="font-semibold">
                  {v.renter}, {bringLine(v.bins, v.large)}
                </p>
                <p>{stop(`Comes ${visitWhen(v.starts_at, place.timezone)}`)}</p>
                {v.what && <p className="whitespace-pre-line">{v.what}</p>}
                {ratingLine(v.rating) && (
                  <p className="text-sm">Other hosts gave them {ratingLine(v.rating)}.</p>
                )}
                {v.urls.length > 0 && (
                  <ul className="flex flex-wrap gap-2">
                    {v.urls.map((url, i) => (
                      <li key={v.photos[i]}>
                        <a href={url} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs */}
                          <img
                            src={url}
                            alt={`Photo ${i + 1} of what ${v.renter} brings`}
                            className="size-32 rounded-lg object-cover"
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-sm text-muted">After a yes they get your address.</p>
                <AnswerForm visit={v.id} renter={v.renter} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {planned.length > 0 && (
        <section aria-labelledby="planned" className={box}>
          <h2 id="planned" className={title}>
            Visits
          </h2>
          <ul className="divide-y divide-line">
            {planned.map((v) => (
              <li key={v.id} className="py-2">
                <span className="block font-semibold">{v.renter}</span>
                <span className="block text-sm text-muted">{hostVisitLine(v, place.timezone)}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            Open the visit in the Staff app when they are there. You can call one off there too.
          </p>
        </section>
      )}
      <section aria-labelledby="trust" className={box}>
        <h2 id="trust" className={title}>
          When something goes wrong
        </h2>
        <Link href="/transfer/host/problems" className="self-start underline">
          Problems and reviews
        </Link>
        {stores && place.mine && <StopForm />}
      </section>
    </>
  );
}

function Helpers({ a }: { a: HostApplication }) {
  return (
    <section aria-labelledby="helpers" className={box}>
      <h2 id="helpers" className={title}>
        Helpers
      </h2>
      <p>
        Someone who takes things in with you. We check their ID and criminal record first, and they
        need their own STOR.IST account.
      </p>
      {a.helpers.length > 0 && (
        <ul className="divide-y divide-line">
          {a.helpers.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span>
                <span className="block font-semibold">{h.name}</span>
                <span className="block text-sm text-muted">
                  {h.email}. {helperLine(h)}
                </span>
              </span>
              <RemoveHelperForm id={h.id} name={h.name} />
            </li>
          ))}
        </ul>
      )}
      <AddHelperForm key={a.helpers.length} />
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
              {n.need === 'bank' && !n.done && <BankButton />}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
