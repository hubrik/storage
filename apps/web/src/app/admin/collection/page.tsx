import Link from 'next/link';
import { listSites } from '@storage/api';
import { dateIn, windowLabel } from '@storage/core';
import { chosenSite, SitePicker } from '@/components/site-picker';
import { requireTeam } from '@/lib/auth';
import { AddWindowForm, RemoveWindowForm } from './forms';

export const metadata = { title: 'Collection' };

export default async function CollectionPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string }>;
}) {
  const { supabase, role } = await requireTeam();
  const sites = await listSites(supabase);
  const site = chosenSite(sites, (await searchParams).site);
  if (!site) {
    return (
      <div>
        <h1 className="font-display text-3xl font-bold">Collection</h1>
        <p className="mt-2">
          No site is set up yet. Give one a time zone in{' '}
          <Link href="/admin/locations" className="font-semibold text-green underline">
            Locations
          </Link>
          .
        </p>
      </div>
    );
  }
  const { data } = await supabase
    .from('collection_windows')
    .select(
      'id, starts_at, ends_at, capacity, bookings:collection_bookings(id, status, customer:profiles(full_name), items:collection_booking_items(item_id)), drop_offs:pickups(id, status, customer:profiles!pickups_customer_id_fkey(full_name), things:pickup_items(item_id))',
    )
    .eq('site_id', site.id)
    .gte('ends_at', new Date().toISOString())
    .order('starts_at');
  const windows = data ?? [];
  const dayOf = (w: { starts_at: string }) => dateIn(site.timezone, new Date(w.starts_at));
  const days = [...new Set(windows.map(dayOf))];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Collection</h1>
        <p className="text-muted">
          Times when customers can come to {site.name}, to collect their things or drop some off,
          and what to pull for each day.
        </p>
      </div>
      <SitePicker sites={sites} current={site.id} href={(id) => `/admin/collection?site=${id}`} />
      {role === 'admin' && (
        <AddWindowForm key={site.id} siteId={site.id} defaultDate={dateIn(site.timezone)} />
      )}
      {days.length === 0 && <p className="text-muted">No collection times set.</p>}
      {days.map((day) => (
        <section key={day} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-bold">
              {new Date(`${day}T12:00:00Z`).toLocaleDateString('en-CA', {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
                timeZone: 'UTC',
              })}
            </h2>
            <Link
              href={`/admin/collection/pick?site=${site.id}&date=${day}`}
              className="min-h-10 py-2 text-sm font-semibold text-green underline"
            >
              Pick list for this day
            </Link>
          </div>
          <ul className="flex flex-col gap-3">
            {windows
              .filter((w) => dayOf(w) === day)
              .map((w) => {
                const active = w.bookings.filter((b) => b.status !== 'cancelled');
                const bringing = w.drop_offs.filter((d) => d.status !== 'cancelled');
                const taken = active.length + bringing.length;
                return (
                  <li key={w.id} className="rounded-xl border border-line bg-white p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-semibold">{windowLabel(w, site.timezone)}</p>
                      <p className="text-sm text-muted">
                        {taken} of {w.capacity} booked
                      </p>
                    </div>
                    {taken > 0 && (
                      <ul className="mt-2 text-sm">
                        {active.map((b) => (
                          <li key={b.id}>
                            {b.customer?.full_name ?? 'Buyer'} · {b.items.length}{' '}
                            {b.items.length === 1 ? 'thing' : 'things'}
                            {b.status === 'completed' ? ' · collected' : ''}
                          </li>
                        ))}
                        {bringing.map((d) => (
                          <li key={d.id}>
                            {d.customer?.full_name ?? 'Customer'} · brings {d.things.length}{' '}
                            {d.things.length === 1 ? 'thing' : 'things'}
                            {d.status === 'collected' ? ' · dropped off' : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                    {role === 'admin' && taken === 0 && (
                      <div className="mt-2">
                        <RemoveWindowForm id={w.id} />
                      </div>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}
