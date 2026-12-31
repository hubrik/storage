import { getHost, hostNeeds, type HostEvent } from '@storage/api';
import {
  HOST_CHECKS,
  HOST_NEED,
  HOST_STATE_SHORT,
  hostPriceLines,
  OFFICE_TZ,
  RIGHT_TO_USE,
  TEAM_PLACE,
} from '@storage/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';
import { ApproveForm, CheckForm, PauseForm, RefuseForm } from './forms';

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
  const host = !['waiting', 'refused', 'withdrawn'].includes(h.state);
  const open = h.state !== 'withdrawn';
  const name = h.host_name ?? h.host_email ?? 'Customer';
  const facts: [string, string][] = [
    ['Space', `${h.place_name} (${TEAM_PLACE[h.place_kind]})`],
    ['Address', h.address ?? 'Removed'],
    ['Right to use it', RIGHT_TO_USE[h.right_to_use]],
    ['Others with a key', h.key_holders ?? 'Nobody'],
    ['About it', h.about],
    ['When people can come', h.times],
    ['Room for', `${h.bins_max} bins and ${h.large_max} large things`],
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
            today={new Date().toLocaleDateString('en-CA', { timeZone: OFFICE_TZ })}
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
