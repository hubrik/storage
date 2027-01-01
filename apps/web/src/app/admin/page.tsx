import { countHostTrouble, countShopWork, countWaitingHosts } from '@storage/api';
import { ITEM_STATUSES, ROLE_LABELS } from '@storage/core';
import Link from 'next/link';
import { StatusBadge } from '@/components/status-badge';
import { requireTeam } from '@/lib/auth';

export const metadata = { title: 'Back office' };

export default async function AdminHome() {
  const { supabase, role } = await requireTeam();
  const [items, rentals, unbound, work, hosts, trouble] = await Promise.all([
    supabase.from('items').select('status'),
    supabase.from('rentals').select('kind').is('ended_at', null),
    supabase.from('labels').select('id', { count: 'exact', head: true }).is('target_id', null),
    countShopWork(supabase),
    countWaitingHosts(supabase),
    countHostTrouble(supabase),
  ]);
  const counts = new Map<string, number>();
  for (const row of items.data ?? []) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  const bins = (rentals.data ?? []).filter((r) => r.kind === 'bin').length;
  const spots = (rentals.data ?? []).filter((r) => r.kind === 'oversized').length;

  const shelved = (rentals.data ?? []).filter((r) => r.kind === 'shelf').length;

  return (
    <>
      <h1 className="font-display text-3xl font-bold">Back office</h1>
      <p className="mt-1 text-muted">You are signed in with the {ROLE_LABELS[role]} role.</p>

      {hosts + trouble > 0 && (
        <section aria-labelledby="hosts" className="mt-8">
          <h2 id="hosts" className="font-display text-xl font-bold">
            Hosts
          </h2>
          <ul className="mt-3 flex flex-wrap gap-3">
            {hosts > 0 && (
              <Todo href="/admin/hosts">
                {hosts === 1 ? '1 application to decide on' : `${hosts} applications to decide on`}
              </Todo>
            )}
            {trouble > 0 && (
              <Todo href="/admin/hosts">
                {trouble === 1 ? '1 thing to look at' : `${trouble} things to look at`}
              </Todo>
            )}
          </ul>
        </section>
      )}

      {work.toList + work.questions > 0 && (
        <section aria-labelledby="to-do" className="mt-8">
          <h2 id="to-do" className="font-display text-xl font-bold">
            To do for the shop
          </h2>
          <ul className="mt-3 flex flex-wrap gap-3">
            {work.toList > 0 && (
              <Todo href="/admin/to-list">
                {work.toList === 1
                  ? '1 thing to check and list'
                  : `${work.toList} things to check and list`}
              </Todo>
            )}
            {work.questions > 0 && (
              <Todo href="/admin/questions">
                {work.questions === 1
                  ? '1 question to answer'
                  : `${work.questions} questions to answer`}
              </Todo>
            )}
          </ul>
        </section>
      )}

      <section aria-labelledby="stock" className="mt-8">
        <h2 id="stock" className="font-display text-xl font-bold">
          Stock
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Items" value={items.data?.length ?? 0} />
          <Stat label="Bins rented" value={bins} />
          <Stat label="Oversized spots rented" value={spots} />
          <Stat label="Things rented in lockers" value={shelved} />
          <Stat label="Blank labels" value={unbound.count ?? 0} />
        </dl>
        <ul className="mt-4 flex flex-wrap gap-2">
          {ITEM_STATUSES.filter((s) => counts.get(s)).map((s) => (
            <li key={s}>
              <Link
                href={`/admin/inventory?status=${s}`}
                className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm"
              >
                <StatusBadge status={s} /> {counts.get(s)}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Todo({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-11 items-center rounded-xl bg-sale-tint px-4 font-semibold text-sale underline"
      >
        {children}
      </Link>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-display text-2xl font-bold">{value}</dd>
    </div>
  );
}
