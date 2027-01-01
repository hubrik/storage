import { getMyHostTrust, hostPhotoLinks, type HostClaim, type TrustStay } from '@storage/api';
import {
  askedLine,
  claimWriter,
  HOST_CLAIM_KIND,
  hostClaimStatus,
  OFFICE_TZ,
  starWords,
} from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { HostPhotoRow } from '@/components/host-photo-row';
import { requireSignedIn } from '@/lib/auth';
import { BlockForm, ClaimForm, NoteForm, ReportForm, ReviewForm, WithdrawForm } from './forms';

export const metadata: Metadata = { title: 'Problems and reviews' };

const box = 'flex flex-col gap-4 rounded-xl border border-line bg-white p-5';
const title = 'font-display text-xl font-bold';
const day = (at: string) =>
  new Date(at).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: OFFICE_TZ });

/** For someone who stores with a host and for the host: what went wrong, reviews and reports. */
export default async function ProblemsPage() {
  const { supabase, profile, customer } = await requireSignedIn('/transfer/host/problems');
  if (!customer) return null;
  const { stays, claims, claim_days } = await getMyHostTrust(supabase);
  const paths = claims.flatMap((c) => c.notes.flatMap((n) => n.photos));
  // The words are still there without them.
  const urls = await hostPhotoLinks(supabase, paths).catch((): Record<string, string> => ({}));
  const hosting = [...stays, ...claims].some((s) => s.you === 'host');
  return (
    <div className="max-w-2xl">
      <nav aria-label="Where this is" className="flex gap-4 text-sm">
        <Link href="/transfer/host" className="inline-flex min-h-11 items-center underline">
          Store with a host
        </Link>
        {hosting && (
          <Link href="/places/host" className="inline-flex min-h-11 items-center underline">
            Hosting
          </Link>
        )}
      </nav>
      <h1 className="font-display text-3xl font-bold">Problems and reviews</h1>
      <div className="mt-6 flex flex-col gap-6">
        {stays.length + claims.length === 0 && (
          <p>Nothing here yet. It starts once you store with a host, or someone stores with you.</p>
        )}
        {claims.map((c) => (
          <Claim key={c.id} c={c} me={profile.id} urls={urls} />
        ))}
        {stays.map((s) => (
          <Person key={s.id} s={s} me={profile.id} />
        ))}
        {stays.length > 0 && (
          <p className="text-sm text-muted">
            You can tell us that something is wrong until {claim_days} days after everything was
            collected.
          </p>
        )}
      </div>
    </div>
  );
}

function Claim({ c, me, urls }: { c: HostClaim; me: string; urls: Record<string, string> }) {
  const open = c.status === 'open';
  return (
    <section aria-labelledby={`claim-${c.id}`} className={box}>
      <div>
        <h2 id={`claim-${c.id}`} className={title}>
          {c.mine ? HOST_CLAIM_KIND[c.kind] : `${c.other} told us: ${HOST_CLAIM_KIND[c.kind]}`}
        </h2>
        <p className="text-sm text-muted">
          {c.practice && 'Practice. '}With {c.other}, {day(c.opened_at)}
          {c.items.length > 0 && `. About: ${c.items.join(', ')}`}
        </p>
      </div>
      <div className="rounded-lg bg-green-tint p-4">
        <p className="font-semibold">{hostClaimStatus(c)}</p>
        {c.closing_words && <p className="whitespace-pre-line">{c.closing_words}</p>}
      </div>
      {askedLine(c.asks_cents) && <p>{askedLine(c.asks_cents)}</p>}
      <ul className="flex flex-col gap-4">
        {c.notes.map((n) => (
          <li key={n.id}>
            <p className="text-sm text-muted">
              {claimWriter(n.side, c.you, c.other)}, {day(n.at)}
            </p>
            <p className="break-words whitespace-pre-line">{n.words}</p>
            <HostPhotoRow paths={n.photos} urls={urls} />
          </li>
        ))}
      </ul>
      {open && (
        <>
          <NoteForm key={c.notes.length} me={me} claim={c.id} other={c.other} />
          {c.mine && <WithdrawForm claim={c.id} />}
        </>
      )}
    </section>
  );
}

function Person({ s, me }: { s: TrustStay; me: string }) {
  return (
    <section aria-labelledby={`with-${s.id}`} className={box}>
      <div>
        <h2 id={`with-${s.id}`} className={title}>
          {s.you === 'host' ? `${s.other} stores with you` : `You store with ${s.other}`}
        </h2>
        {(s.practice || s.ended) && (
          <p className="text-sm text-muted">
            {[s.practice && 'Practice', s.ended && 'Ended'].filter(Boolean).join(', ')}
          </p>
        )}
      </div>
      {s.review && (
        <p>
          You gave {starWords(s.review.stars)}
          {s.review.words && `: ${s.review.words}`}
        </p>
      )}
      {s.their_review && (
        <p>
          {s.other} gave you {starWords(s.their_review.stars)}
          {s.their_review.words && `: ${s.their_review.words}`}
        </p>
      )}
      {s.can_claim && <ClaimForm me={me} stay={s} />}
      {s.can_review && <ReviewForm key={JSON.stringify(s.review)} stay={s} />}
      {!s.practice && (
        <>
          <ReportForm stay={s} />
          <BlockForm key={String(s.blocked)} stay={s} />
        </>
      )}
    </section>
  );
}
