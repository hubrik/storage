import { findHosts, getHostStorage, getHostTimes } from '@storage/api';
import {
  bringLine,
  HOST_PAY_WORDS,
  hostRules,
  hoursLines,
  quoteLine,
  ratingLine,
  starWords,
} from '@storage/core';
import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { z } from 'zod';
import { Field } from '@/components/action-form';
import { plain } from '@/components/button-styles';
import { CardFirst } from '@/components/card-first';
import { requireSignedIn } from '@/lib/auth';
import { AskForm } from '../forms';
import { HostList } from './host-list';

export const metadata: Metadata = { title: 'Find a host' };

const amount = (most: number) => z.coerce.number().int().min(0).max(most);
const asked = z.object({
  bins: amount(999).catch(1),
  large: amount(99).catch(0),
  host: z.uuid().optional().catch(undefined),
});

/** Find a host with room, and ask to bring things. The address comes only after a yes. */
export default async function FindHostPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/transfer/host/find');
  if (!customer) return null;
  const { bins, large, host: wanted } = asked.parse(await searchParams);
  const storage = await getHostStorage(supabase);
  const hosts = storage.can_find && bins + large > 0 ? await findHosts(supabase, bins, large) : [];
  const host = hosts.find((h) => h.id === wanted);
  const slots = host ? await getHostTimes(supabase, host.id) : [];

  return (
    <div className="max-w-2xl">
      <nav aria-label="Where this is" className="text-sm">
        <Link
          href={
            host
              ? `/transfer/host/find?${new URLSearchParams({ bins: String(bins), large: String(large) })}`
              : '/transfer/host'
          }
          className="inline-flex min-h-11 items-center underline"
        >
          {host ? 'All hosts' : 'Store with a host'}
        </Link>
      </nav>
      <h1 className="font-display text-3xl font-bold">
        {host ? `Ask ${host.host}` : 'Find a host'}
      </h1>
      {!storage.can_find ? (
        <p className="mt-6">It is not open yet.</p>
      ) : (
        <div className="mt-6 flex flex-col gap-6">
          <Form action="/transfer/host/find" className="flex flex-wrap items-end gap-3">
            {host && <input type="hidden" name="host" value={host.id} />}
            <Field
              label="How many bins?"
              name="bins"
              type="number"
              min={0}
              max={999}
              defaultValue={bins}
            />
            <Field
              label="Things that do not fit in a bin"
              name="large"
              type="number"
              min={0}
              max={99}
              defaultValue={large}
            />
            <button type="submit" className={plain}>
              Show who has room
            </button>
          </Form>
          {host ? (
            <>
              <div className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4">
                <p>{host.intro}</p>
                <p className="text-muted">
                  {host.area}. Open {hoursLines(host.opening).join(', ')}.
                </p>
                {ratingLine(host.rating) && <p>{ratingLine(host.rating)}</p>}
                {host.said.length > 0 && (
                  <ul className="flex flex-col gap-1 text-sm">
                    {host.said.map((r) => (
                      <li key={`${r.by} ${r.at}`}>
                        <span className="font-semibold">
                          {r.by}, {starWords(r.stars)}:
                        </span>{' '}
                        {r.words}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="font-semibold">
                  {bringLine(bins, large)}: {quoteLine(host, bins, large)}
                </p>
                <p className="text-sm text-muted">{HOST_PAY_WORDS}</p>
              </div>
              {storage.card ? (
                <AskForm
                  key={host.id}
                  me={profile.id}
                  host={{ id: host.id, name: host.host, timeZone: host.timezone }}
                  bins={bins}
                  large={large}
                  slots={slots}
                  rules={hostRules(storage.notice_days)}
                />
              ) : (
                <CardFirst from="transfer/host" saved={false}>
                  You need one to ask a host. After that you come back to Store with a host.
                </CardFirst>
              )}
            </>
          ) : bins + large === 0 ? (
            <p>Say how much you want to store.</p>
          ) : hosts.length === 0 ? (
            <p>Nobody has room for that right now. Try fewer bins, or look again later.</p>
          ) : (
            <section aria-label="Who has room" className="flex flex-col gap-4">
              {wanted && <p>That host has no room for this. These do.</p>}
              <HostList hosts={hosts} bins={bins} large={large} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
