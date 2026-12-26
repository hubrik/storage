import {
  binTitle,
  getDeliveryStops,
  listSites,
  listUpcomingPickups,
  pickupWhen,
  siteLabel,
  type DeliveryStop,
} from '@storage/api';
import { dateIn, dayName, formatCents, OFFICE_TZ } from '@storage/core';
import { requireTeam } from '@/lib/auth';
import { AssignForm } from './assign-form';
import { CancelDelivery } from './cancel-delivery';

export const metadata = { title: 'Pickups' };

export default async function PickupsPage() {
  const { supabase } = await requireTeam();
  const sites = await listSites(supabase);
  // From the earliest "today" of any site, so none drops off early.
  const today = sites.map((s) => dateIn(s.timezone)).sort()[0] ?? dateIn(OFFICE_TZ);
  const [pickups, deliveries, driverRows] = await Promise.all([
    listUpcomingPickups(supabase, today),
    getDeliveryStops(supabase, today),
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
  const days = [
    ...new Set([...pickups.map((p) => p.pickup_date), ...deliveries.map((d) => d.delivery_date)]),
  ].sort();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Pickups, drop-offs and deliveries</h1>
        <p className="text-muted">
          Booked from today on. Give each pickup and delivery a driver; drivers see only theirs.
        </p>
      </div>
      {days.length === 0 && <p className="text-muted">Nothing booked.</p>}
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
                      <p className="font-semibold">
                        {p.customer?.full_name ?? 'Customer'}
                        {p.window && <span className="font-normal"> · drop-off</span>}
                      </p>
                      <p className="text-sm text-muted">
                        {p.status === 'collected'
                          ? `Collected: ${p.collected_count} signed off by ${p.signed_off_name}`
                          : `${scanned} of ${p.pickup_items.length} scanned`}
                      </p>
                    </div>
                    {siteName(p.site_id) && (
                      <p className="text-sm font-semibold">To {siteName(p.site_id)}</p>
                    )}
                    {p.window ? (
                      <p className="text-sm">
                        They come {pickupWhen(p)}. Scan it in the staff app.
                      </p>
                    ) : (
                      <p className="text-sm">{p.address}</p>
                    )}
                    {p.customer?.phone && <p className="text-sm text-muted">{p.customer.phone}</p>}
                    {p.notes && <p className="text-sm text-muted">Note: {p.notes}</p>}
                    <p className="mt-2 text-sm">
                      {p.pickup_items.map((i) => i.item.title ?? 'Unnamed').join(', ')}
                    </p>
                    {p.status === 'booked' && !p.window && (
                      <div className="mt-3">
                        <AssignForm
                          what="pickup"
                          id={p.id}
                          driverId={p.driver_id}
                          drivers={drivers}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            {deliveries
              .filter((d) => d.delivery_date === day)
              .map((d) => (
                <Delivery key={d.id} delivery={d} from={siteName(d.site_id)} drivers={drivers} />
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Bins that go to a customer's door. */
function Delivery({
  delivery: d,
  from,
  drivers,
}: {
  delivery: DeliveryStop;
  from: string | null;
  drivers: { id: string; name: string }[];
}) {
  const customer = d.customer_name ?? 'Customer';
  const loaded = d.bins.filter((b) => b.loaded).length;
  return (
    <li className="rounded-xl border border-green bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">
          {customer} <span className="font-normal">· delivery</span>
        </p>
        <p className="text-sm text-muted">
          {d.status === 'delivered'
            ? `Delivered to ${d.received_by}`
            : `${loaded} of ${d.bins.length} ${d.bins.length === 1 ? 'bin' : 'bins'} in the van`}
        </p>
      </div>
      {from && <p className="text-sm font-semibold">From {from}</p>}
      <p className="text-sm">{d.address}</p>
      {d.customer_phone && <p className="text-sm text-muted">{d.customer_phone}</p>}
      {d.notes && <p className="text-sm text-muted">Note: {d.notes}</p>}
      <ul className="mt-2 text-sm">
        {d.bins.map((b) => (
          <li key={b.id}>
            <strong>{binTitle(b)}</strong>: {b.things.join(', ')}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm">
        {d.price_cents > 0 ? `${formatCents(d.price_cents)} on their bill` : 'Free'}
        {!!d.unpaid && `. Owes ${formatCents(d.unpaid)} on past bills`}
      </p>
      {d.status === 'booked' && (
        <div className="mt-3 flex flex-col gap-2">
          <AssignForm what="delivery" id={d.id} driverId={d.driver_id} drivers={drivers} />
          <CancelDelivery id={d.id} customer={customer} />
        </div>
      )}
    </li>
  );
}
