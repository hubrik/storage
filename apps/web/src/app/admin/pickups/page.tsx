import { listSites, listUpcomingPickups, siteLabel } from '@storage/api';
import { dateIn, OFFICE_TZ } from '@storage/core';
import { requireTeam } from '@/lib/auth';
import { AssignForm } from './assign-form';

export const metadata = { title: 'Pickups' };

const dayName = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

export default async function PickupsPage() {
  const { supabase } = await requireTeam();
  const sites = await listSites(supabase);
  // From the earliest "today" of any site, so none drops off early.
  const today = sites.map((s) => dateIn(s.timezone)).sort()[0] ?? dateIn(OFFICE_TZ);
  const [pickups, driverRows] = await Promise.all([
    listUpcomingPickups(supabase, today),
    supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('role', ['driver', 'staff', 'admin'])
      .order('full_name'),
  ]);
  const drivers = (driverRows.data ?? []).map((d) => ({
    id: d.id,
    name: d.full_name ?? d.email ?? 'Team member',
  }));
  const siteName = (id: string) => {
    const site = sites.find((s) => s.id === id);
    return site && sites.length > 1 ? siteLabel(site, sites) : null;
  };
  const days = [...new Set(pickups.map((p) => p.pickup_date))];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Pickups</h1>
        <p className="text-muted">
          Booked pickups from today on. Give each one a driver; drivers see only theirs.
        </p>
      </div>
      {days.length === 0 && <p className="text-muted">No pickups booked.</p>}
      {days.map((day) => (
        <section key={day} className="flex flex-col gap-3">
          <h2 className="font-display text-xl font-bold">{dayName(day)}</h2>
          <ul className="flex flex-col gap-3">
            {pickups
              .filter((p) => p.pickup_date === day)
              .map((p) => {
                const scanned = p.pickup_items.filter((i) => i.item.status !== 'expected').length;
                return (
                  <li key={p.id} className="rounded-xl border border-line bg-white p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-semibold">{p.customer?.full_name ?? 'Customer'}</p>
                      <p className="text-sm text-muted">
                        {p.status === 'collected'
                          ? `Collected: ${p.collected_count} signed off by ${p.signed_off_name}`
                          : `${scanned} of ${p.pickup_items.length} scanned`}
                      </p>
                    </div>
                    {siteName(p.site_id) && (
                      <p className="text-sm font-semibold">To {siteName(p.site_id)}</p>
                    )}
                    <p className="text-sm">{p.address}</p>
                    {p.customer?.phone && <p className="text-sm text-muted">{p.customer.phone}</p>}
                    {p.notes && <p className="text-sm text-muted">Note: {p.notes}</p>}
                    <p className="mt-2 text-sm">
                      {p.pickup_items.map((i) => i.item.title ?? 'Unnamed').join(', ')}
                    </p>
                    {p.status === 'booked' && (
                      <div className="mt-3">
                        <AssignForm pickupId={p.id} driverId={p.driver_id} drivers={drivers} />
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
