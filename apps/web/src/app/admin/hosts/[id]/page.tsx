import { getHost, getHostTrust, helperLine, hostNeeds, type HostEvent } from '@storage/api';
import {
  HOST_CHECKS,
  HOST_NEED,
  HOST_STATE_SHORT,
  hostPriceLines,
  hoursLines,
  OFFICE_TZ,
  RIGHT_TO_USE,
  TEAM_PLACE,
  type VisitStatus,
} from '@storage/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';
import { HostPaymentList } from '../payments';
import { HostTrustList } from '../trust';
import { AskCheckForm, StartMoveOutForm } from '../trust-forms';
import {
  AddStayForm,
  ApproveForm,
  CheckForm,
  ClearHelperForm,
  EndStayForm,
  PauseForm,
  RefuseForm,
  RemoveHelperForm,
} from './forms';

export const metadata = { title: 'Host' };

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-CA', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: OFFICE_TZ,
  });

const EVENT: Record<HostEvent, string> = {
  applied: 'Applied',
  changed: 'Changed the application',
  check_passed: 'Passed',
  check_failed: 'Did not pass',
  approved: 'Approved',
  refused: 'Refused',
  second_look: 'Asked for a second look',
  host_paused: 'Took a break',
  host_resumed: 'Started again',
  team_paused: 'Paused',
  team_resumed: 'Ended the pause',
  withdrawn: 'Withdrew',
  trained: 'Read the training',
  helper_added: 'Added a helper',
  helper_cleared: 'Checked a helper',
  helper_removed: 'Removed a helper',
  stay_added: 'Added someone who stores there',
  stay_ended: 'Ended storing for someone',
  taken_back: 'Took a mistake off the list',
  spot_check_asked: 'Asked for a surprise check',
  spot_check_missed: 'Missed a surprise check',
  spot_check_right: 'A surprise check was right',
  spot_check_wrong: 'A surprise check was not right',
  claim_opened: 'Told us that something went wrong',
  claim_closed: 'Closed what went wrong',
  stop_asked: 'Has to stop at once',
  move_out_started: 'Started moving everything out',
  move_out_ended: 'Everything is out',
  move_out_called_off: 'Called off moving everything out',
  review_hidden: 'Hid a review',
};

const VISIT: Record<VisitStatus, string> = {
  asked: 'waiting for the host',
  booked: 'booked',
  open: 'going on now',
  checking: 'the customer checks it',
  done: 'done, both confirmed it',
  declined: 'the host said no',
  cancelled: 'called off',
  expired: 'did not happen',
};

/** The kind of check is kept as it is in the code. */
const noteOf = (note: string | null) => {
  if (!note) return '';
  const kind = HOST_CHECKS.find((k) => note === k || note.startsWith(`${k}: `));
  return kind ? `${HOST_NEED[kind].name}${note.slice(kind.length)}` : note;
};

const box = 'flex flex-col gap-3 rounded-xl border border-line bg-white p-4';
const title = 'font-display text-xl font-bold';

export default async function HostPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const h = id.success ? await getHost(supabase, id.data) : null;
  if (!h) notFound();
  const trust = await getHostTrust(supabase, h.id);
  const kinds = [false, true].filter((practice) =>
    h.stays.some((s) => !s.ended_at && s.practice === practice && s.things > 0),
  );
  const week = new Date(new Date().getTime() + 7 * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: OFFICE_TZ,
  });
  const host = !['waiting', 'refused', 'withdrawn'].includes(h.state);
  const open = h.state !== 'withdrawn';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: OFFICE_TZ });
  const name = h.host_name ?? h.host_email ?? 'Customer';
  const facts: [string, string][] = [
    ['Space', `${h.place_name} (${TEAM_PLACE[h.place_kind]})`],
    ['Address', h.address ?? 'Removed'],
    ['Right to use it', RIGHT_TO_USE[h.right_to_use]],
    ['Others with a key', h.key_holders ?? 'Nobody'],
    ['About it, for us', h.about],
    ['Part of town', h.area ?? 'Not given yet'],
    ['What people read', h.intro ?? 'Not given yet'],
    ['In the list', h.listed ? 'Yes, people can find it' : 'No'],
    ['When people can come', h.times],
    ['Opening times', hoursLines(h.opening).join('\n') || 'Not given yet'],
    [
      'In use',
      `${h.bins_used} of ${h.bins_max} bins and ${h.large_used} of ${h.large_max} large things`,
    ],
    ['Prices', hostPriceLines(h).join(', ')],
  ];
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <Link href="/admin/hosts" className="text-sm underline">
          Hosts
        </Link>
        <h1 className="mt-1 font-display text-3xl font-bold">{name}</h1>
        <p className="text-muted">
          {HOST_STATE_SHORT[h.state]} · {h.host_email}
          {h.host_phone ? ` · ${h.host_phone}` : ''} ·{' '}
          <Link href={`/admin/customers/${h.host_id}`} className="underline">
            Customer page
          </Link>
        </p>
        {h.state === 'refused' && h.reason && <p className="mt-2">Why: {h.reason}</p>}
        {h.team_pause_reason && <p className="mt-2">Why it is paused: {h.team_pause_reason}</p>}
      </div>

      <section aria-labelledby="what" className={box}>
        <h2 id="what" className={title}>
          What they offer
        </h2>
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[12rem_1fr]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="whitespace-pre-line">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {open && (
        <section aria-labelledby="checks" className={box}>
          <h2 id="checks" className={title}>
            Checks
          </h2>
          <ul className="divide-y divide-line">
            {hostNeeds(h).map((n) => (
              <li key={n.need} className="py-2">
                <span className="font-semibold">
                  {n.done ? '✓' : '○'} {n.name}
                </span>
                <span className="block text-sm text-muted">
                  {n.done || n.detail !== HOST_NEED[n.need].how ? n.detail : 'Not yet.'}
                </span>
              </li>
            ))}
          </ul>
          <h3 className="border-t border-line pt-4 font-semibold">Add a result</h3>
          <p className="text-sm text-muted">
            Only the result and the dates. Do not keep a copy of someone’s ID or criminal record.
          </p>
          <CheckForm
            id={h.id}
            kinds={HOST_CHECKS.filter((k) => k !== 'key_holders' || h.key_holders !== null)}
            today={today}
          />
        </section>
      )}

      {open && (
        <section aria-labelledby="decide" className={`${box} gap-6`}>
          <h2 id="decide" className={title}>
            Decide
          </h2>
          {!host &&
            (h.missing.length > 0 ? (
              <p>You can approve them once every check above is done.</p>
            ) : (
              <ApproveForm id={h.id} />
            ))}
          {host && (
            <PauseForm key={h.team_paused_at} id={h.id} paused={h.team_paused_at !== null} />
          )}
          {h.state !== 'refused' && <RefuseForm key={String(host)} id={h.id} host={host} />}
        </section>
      )}

      {open && (
        <section aria-labelledby="work" className={`${box} gap-4`}>
          <h2 id="work" className={title}>
            Who stores there
          </h2>
          <p className="text-sm text-muted">
            {h.trained_at
              ? `${name} read the training on ${when(h.trained_at)}.`
              : `${name} has not read the training in the staff app yet. They cannot take anything in before that.`}
          </p>
          {h.stays.length > 0 && (
            <ul className="divide-y divide-line">
              {h.stays.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span>
                    <Link
                      href={`/admin/customers/${s.renter_id}`}
                      className="font-semibold underline"
                    >
                      {s.renter ?? 'Customer'}
                    </Link>
                    <span className="block text-sm text-muted">
                      {s.practice ? 'Practice' : 'For real'},{' '}
                      {s.ended_at
                        ? `ended ${when(s.ended_at)}`
                        : `${s.things} things in ${s.bins} bins`}
                    </span>
                    {s.notice_by && s.ends_on && !s.ended_at && (
                      <span className="block text-sm">
                        {s.notice_by === 'host' ? 'The host' : 'The customer'} gave notice. It ends
                        on {s.ends_on}.
                      </span>
                    )}
                    {s.visits.map((v) => (
                      <span key={v.id} className="block text-sm text-muted">
                        {v.kind === 'in' ? 'Bringing' : 'Collecting'}, {when(v.starts_at)}:{' '}
                        {VISIT[v.status]}
                        {v.words && `. "${v.words}"`}
                        {v.broken_seals > 0 && (
                          <strong className="block text-danger">
                            {v.broken_seals === 1
                              ? '1 seal was broken or different.'
                              : `${v.broken_seals} seals were broken or different.`}
                          </strong>
                        )}
                      </span>
                    ))}
                  </span>
                  {!s.ended_at && s.practice && <EndStayForm id={s.id} things={s.things} />}
                </li>
              ))}
            </ul>
          )}
          {h.state !== 'refused' && (
            <>
              <p className="text-sm text-muted">
                People book the host themselves. A practice is for trying it out first, and is
                cleared away when it ends.
              </p>
              <AddStayForm key={h.stays.length} id={h.id} />
            </>
          )}
        </section>
      )}

      <HostTrustList db={supabase} trust={trust} />

      {kinds.length > 0 && (
        <section aria-labelledby="trust" className={`${box} gap-4`}>
          <h2 id="trust" className={title}>
            Check, or move everything out
          </h2>
          <p className="text-sm text-muted">
            A surprise check comes by itself now and then. You can also ask for one now.
          </p>
          {kinds.map((practice) => (
            <div key={String(practice)} className="flex flex-col gap-3">
              {!trust.checks.some((c) => c.practice === practice && c.status === 'open') && (
                <AskCheckForm id={h.id} practice={practice} />
              )}
              {!trust.move_outs.some((m) => m.practice === practice && !m.ended_at) && (
                <StartMoveOutForm id={h.id} practice={practice} by={week} />
              )}
            </div>
          ))}
        </section>
      )}

      {h.payments.length > 0 && (
        <section aria-labelledby="payments" className={box}>
          <h2 id="payments" className={title}>
            Payments
          </h2>
          <HostPaymentList payments={h.payments} />
        </section>
      )}

      {open && h.helpers.length > 0 && (
        <section aria-labelledby="helpers" className={box}>
          <h2 id="helpers" className={title}>
            Helpers
          </h2>
          <ul className="divide-y divide-line">
            {h.helpers.map((p) => (
              <li key={p.id} className="flex flex-col gap-3 py-3">
                <span>
                  <span className="font-semibold">{p.name}</span>
                  <span className="block text-sm text-muted">
                    {p.email}. {helperLine(p)}
                  </span>
                </span>
                {!p.cleared && <ClearHelperForm id={p.id} name={p.name} today={today} />}
                <RemoveHelperForm id={p.id} name={p.name} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {h.earlier.length > 0 && (
        <section aria-labelledby="earlier" className={box}>
          <h2 id="earlier" className={title}>
            Applied before
          </h2>
          <ul>
            {h.earlier.map((e) => (
              <li key={e.id}>
                <Link href={`/admin/hosts/${e.id}`} className="underline">
                  {e.place_name}, {when(e.created_at)}
                </Link>
                {e.reason && `: ${e.reason}`}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="history" className={box}>
        <h2 id="history" className={title}>
          History
        </h2>
        <ul className="divide-y divide-line">
          {h.events.map((e) => (
            <li key={e.id} className="py-2">
              {EVENT[e.what]}
              {e.note && `: ${noteOf(e.note)}`}
              <span className="block text-sm text-muted">
                {when(e.at)}
                {e.by ? ` · ${e.by}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
