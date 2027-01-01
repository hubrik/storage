import {
  getHostStorage,
  getHostTimes,
  photoUrls,
  sealLine,
  type HostStorageStay,
} from '@storage/api';
import {
  formatCents,
  hostBillWords,
  hostPeriod,
  hoursLines,
  isLive,
  leavingLine,
  nextRentLine,
  noticeLine,
  renterVisitWords,
} from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { plain, primary } from '@/components/button-styles';
import { CardButton } from '@/components/card-button';
import { HostPayments } from '@/components/host-money';
import { RefreshSoon } from '@/components/refresh-soon';
import { ToTransfer } from '@/components/to-transfer';
import { requireSignedIn } from '@/lib/auth';
import { AskUsForm, CallOffForm, CollectForm, ConfirmForm, MoveForm, NoticeForm } from './forms';

export const metadata: Metadata = { title: 'Store with a host' };

/** "January 5" */
const checkedOn = (at: string, timeZone: string) =>
  new Date(at).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone });

const SOON = 3 * 60 * 60 * 1000;

/** The two of them stand at the door, or will soon. */
const atTheDoor = ({ visit: v }: HostStorageStay, now: number) =>
  v?.status === 'open' ||
  v?.status === 'checking' ||
  (v?.status === 'booked' && Date.parse(v.starts_at) - now < SOON);

/** What someone stores with a host: the visit, the code for the door, checking it, and ending it. */
export default async function HostStoragePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, customer } = await requireSignedIn('/transfer/host');
  if (!customer) return null;
  const [{ card: cardCame }, { can_find, card, notice_days, payments, stays }] = await Promise.all([
    searchParams,
    getHostStorage(supabase),
  ]);
  const waiting = cardCame === 'saved' && !card;
  const unpaid = payments.some((p) => p.status === 'failed');
  const charging = payments.some((p) => p.status === 'due' || p.status === 'processing');
  const paths = stays.flatMap((s) => s.things.flatMap((t) => t.photo ?? []));
  const [urls, times] = await Promise.all([
    // The names are still there without them.
    photoUrls(supabase, paths).catch((): Record<string, string> => ({})),
    Promise.all(
      stays.map((s) =>
        s.things.length > 0 || s.visit?.status === 'asked' || s.visit?.status === 'booked'
          ? getHostTimes(supabase, s.application_id)
          : [],
      ),
    ),
  ]);
  const now = new Date().getTime();

  return (
    <div className="max-w-2xl">
      <ToTransfer />
      <h1 className="font-display text-3xl font-bold">Store with a host</h1>
      {(waiting || charging || stays.some((s) => atTheDoor(s, now))) && <RefreshSoon every={5} />}
      <div className="mt-6 flex flex-col gap-6">
        {cardCame === 'saved' && (
          <p role="status" className="text-green">
            {waiting
              ? 'Waiting for Stripe to tell us about your card. This page goes on by itself.'
              : 'Your card is saved. A changed card can take a minute to show here.'}
          </p>
        )}
        {unpaid && (
          <section aria-labelledby="unpaid" className="rounded-xl border border-line bg-white p-5">
            <h2 id="unpaid" className="font-display text-xl font-bold">
              A payment did not go through
            </h2>
            <p className="mt-2">
              Change your card, and we try again at once. You can collect your things as always, but
              not bring more until it is paid.
            </p>
            <CardButton from="transfer/host" change />
          </section>
        )}
        {stays.length === 0 && (
          <p>
            A host is someone near you with a dry, locked space. They take your things in with you,
            label them, and close every bin with a numbered seal.
          </p>
        )}
        {stays.map((s, i) => (
          <Stay
            key={s.id}
            s={s}
            urls={urls}
            slots={times[i] ?? []}
            days={notice_days.you}
            canAdd={can_find && !unpaid}
          />
        ))}
        {can_find && !unpaid ? (
          <Link
            href="/transfer/host/find"
            className={`flex items-center self-start ${stays.length > 0 ? plain : primary}`}
          >
            {stays.length > 0 ? 'Find another host' : 'Find a host'}
          </Link>
        ) : (
          !can_find && stays.length === 0 && <p className="text-muted">It is not open yet.</p>
        )}
        <Link href="/transfer/host/problems" className={`flex items-center self-start ${plain}`}>
          Problems and reviews
        </Link>
        {payments.length > 0 && (
          <section
            aria-labelledby="payments"
            className="rounded-xl border border-line bg-white p-5"
          >
            <h2 id="payments" className="font-display text-xl font-bold">
              Payments
            </h2>
            <HostPayments payments={payments} />
          </section>
        )}
      </div>
    </div>
  );
}

function Stay({
  s,
  urls,
  slots,
  days,
  canAdd,
}: {
  s: HostStorageStay;
  urls: Record<string, string>;
  slots: string[];
  days: number;
  canAdd: boolean;
}) {
  const v = s.visit;
  const live = !!v && isLive(v.status);
  const said =
    v && (v.status !== 'done' || s.things.length === 0) && renterVisitWords(v, s.host, s.timezone);
  const binOf = (id: string | null) => s.bins.find((b) => b.id === id);
  const checking = v?.status === 'checking';
  const things = checking ? s.things.filter((t) => v.items.includes(t.id)) : s.things;
  const hours = hoursLines(s.opening);
  const next = s.rent && nextRentLine(s.rent, s.ends_on);
  return (
    <section
      aria-labelledby={`host-${s.id}`}
      className="flex flex-col gap-4 rounded-xl border border-line bg-white p-5"
    >
      <h2 id={`host-${s.id}`} className="font-display text-xl font-bold">
        {s.area ? `${s.host}, ${s.area}` : s.host}
      </h2>
      {said && (
        <div className="flex flex-col gap-2 rounded-lg bg-green-tint p-4">
          <p className="font-semibold">{said.title}</p>
          <p>{said.words}</p>
          {!live && v.ended_by === 'host' && v.words && (
            <p className="whitespace-pre-line">They wrote: {v.words}</p>
          )}
          {v.status === 'booked' && v.code && (
            <>
              <p>Give {s.host} this code when you are there, not before.</p>
              <p
                aria-label={`Code ${v.code.split('').join(' ')}`}
                role="img"
                className="font-display text-4xl font-bold tracking-widest"
              >
                {v.code.slice(0, 3)} {v.code.slice(3)}
              </p>
            </>
          )}
          {v.status === 'open' && v.problem && (
            <p>
              You said: {v.problem}. {s.host} looks at it now.
            </p>
          )}
        </div>
      )}
      {s.address && <p>Address: {s.address}</p>}
      {s.leaving && s.ends_on && (
        <div className="flex flex-col gap-2 rounded-lg bg-sale-tint p-4">
          <p className="font-semibold">{s.host} has to stop storing</p>
          <p>
            {leavingLine(s.ends_on)} Why: {s.leaving.reason}
          </p>
          {s.leaving.asked_us ? (
            <p>You asked us to collect it for you. We tell you when we have it.</p>
          ) : (
            <AskUsForm stay={s.id} />
          )}
        </div>
      )}
      {!s.leaving && s.notice_by && s.ends_on && (
        <p>
          {noticeLine(s.notice_by, s.ends_on, 'renter', s.host)} Collect everything before then.
        </p>
      )}
      {!checking && next && <p>{next}</p>}
      {things.length > 0 && (
        <>
          {!checking && hours.length > 0 && (
            <p className="text-sm text-muted">Open {hours.join(', ')}.</p>
          )}
          {!checking && s.checked_at && (
            <p className="text-sm text-muted">
              We asked for a photo of your closed bin on {checkedOn(s.checked_at, s.timezone)}. It
              was right.
            </p>
          )}
          <ul className="divide-y divide-line">
            {things.map((t) => {
              const bin = binOf(t.bin_id);
              const url = t.photo && urls[t.photo];
              return (
                <li key={t.id} className="flex items-center gap-3 py-2">
                  {url && (
                    // eslint-disable-next-line @next/next/no-img-element -- a private link that ends
                    <img src={url} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
                  )}
                  <span className="min-w-0">
                    <Link href={`/stuff/${t.id}`} className="font-semibold break-words underline">
                      {t.title}
                    </Link>
                    <span className="block text-sm text-muted">
                      {bin
                        ? [bin.name, !checking && bin.seal && `seal ${bin.seal}`]
                            .filter(Boolean)
                            .join(', ')
                        : 'Outside the bins, with its own label'}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {checking && (
        <>
          {v.seals.map((b) => (
            <p key={b.bin_id}>{sealLine(v.kind, b)}</p>
          ))}
          {v.bill && (
            <div className="rounded-lg bg-green-tint p-4">
              <p className="font-semibold">
                With your yes we charge {formatCents(v.bill.cents)} to your card.
              </p>
              <ul>
                {v.bill.lines.map((l) => (
                  <li key={`${l.what} ${l.each_cents}`} className="flex justify-between gap-4">
                    <span>{hostBillWords(l)}</span>
                    <span>{formatCents(l.cents)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted">
                The rent is for {hostPeriod(v.bill.from, v.bill.to)}.
              </p>
            </div>
          )}
          <ConfirmForm visit={v.id} host={s.host} />
        </>
      )}
      {(v?.status === 'asked' || v?.status === 'booked') && (
        <>
          <MoveForm visit={v.id} slots={slots} timeZone={s.timezone} />
          <CallOffForm visit={v.id} host={s.host} />
        </>
      )}
      {s.things.length > 0 && !live && (
        <>
          <CollectForm
            stay={s.id}
            things={s.things.map((t) => ({
              id: t.id,
              title: t.title,
              bin: binOf(t.bin_id)?.name,
            }))}
            slots={slots}
            timeZone={s.timezone}
          />
          {canAdd && !s.ends_on && (
            <Link
              href={`/transfer/host/find?${new URLSearchParams({ host: s.application_id })}`}
              className={`flex items-center self-start ${plain}`}
            >
              Bring more
            </Link>
          )}
        </>
      )}
      {s.things.length > 0 && !checking && s.notice_by !== 'host' && !s.leaving && (
        <NoticeForm
          key={String(s.notice_by)}
          stay={s.id}
          host={s.host}
          days={days}
          given={s.notice_by === 'renter'}
        />
      )}
    </section>
  );
}
