import { ITEM_STATUSES, ROLE_LABELS } from '@storage/core';
import Link from 'next/link';
import { StatusBadge } from '@/components/status-badge';
import { requireTeam } from '@/lib/auth';

export const metadata = { title: 'Back office' };

export default async function AdminHome() {
  const { supabase, role } = await requireTeam();
  const [items, rentals, unbound] = await Promise.all([
    supabase.from('items').select('status'),
    supabase.from('rentals').select('kind').is('ended_at', null),
    supabase.from('labels').select('id', { count: 'exact', head: true }).is('target_id', null),
  ]);
  const counts = new Map<string, number>();
  for (const row of items.data ?? []) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  const bins = (rentals.data ?? []).filter((r) => r.kind === 'bin').length;
  const spots = (rentals.data ?? []).filter((r) => r.kind === 'oversized').length;

  return (
    <>
      <h1 className="font-display text-3xl font-bold">Back office</h1>
      <p className="mt-1 text-muted">You are signed in with the {ROLE_LABELS[role]} role.</p>

      <section aria-labelledby="stock" className="mt-8">
        <h2 id="stock" className="font-display text-xl font-bold">
          Stock
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Items" value={items.data?.length ?? 0} />
          <Stat label="Bins rented" value={bins} />
          <Stat label="Oversized spots rented" value={spots} />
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

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-display text-2xl font-bold">{value}</dd>
    </div>
  );
}
