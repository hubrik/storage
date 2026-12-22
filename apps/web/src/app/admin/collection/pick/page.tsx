import { getPickList, groupPickList, listSites, needsPulling } from '@storage/api';
import { dateIn, timeIn } from '@storage/core';
import { redirect } from 'next/navigation';
import { chosenSite, SitePicker } from '@/components/site-picker';
import { requireTeam } from '@/lib/auth';

export const metadata = { title: 'Pick list' };

export default async function PickListPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; date?: string }>;
}) {
  const { supabase } = await requireTeam();
  const { site: siteId, date: raw } = await searchParams;
  const sites = await listSites(supabase);
  const site = chosenSite(sites, siteId);
  // The collection page says what to set up.
  if (!site) redirect('/admin/collection');
  const date = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : dateIn(site.timezone);
  const rows = await getPickList(supabase, site.id, date);
  const left = rows.filter(needsPulling).length;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Pick list for {date}</h1>
        <p className="text-muted">
          {site.name} · {rows.length} booked · {left} to pull · walk it locker by locker, shelf by
          shelf.
        </p>
      </div>
      <SitePicker
        sites={sites}
        current={site.id}
        href={(id) => `/admin/collection/pick?site=${id}&date=${date}`}
      />
      {groupPickList(rows).map((locker) => (
        <section key={locker.locker} className="flex flex-col gap-2">
          <h2 className="font-display text-xl font-bold">{locker.locker}</h2>
          {locker.shelves.map((shelf) => (
            <div key={shelf.shelf}>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">
                Shelf {shelf.shelf}
              </h3>
              <table className="mt-1 w-full text-left text-sm">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-semibold">Thing</th>
                    <th className="py-1 pr-3 font-semibold">From</th>
                    <th className="py-1 pr-3 font-semibold">Label</th>
                    <th className="py-1 pr-3 font-semibold">For</th>
                    <th className="py-1 font-semibold">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {shelf.rows.map((r) => (
                    <tr key={r.item_id} className="border-t border-line">
                      <td className="py-2 pr-3">
                        {r.title ?? 'Unnamed'}
                        {!needsPulling(r) && <span className="ml-2 text-green">pulled</span>}
                      </td>
                      <td className="py-2 pr-3">{r.place}</td>
                      <td className="py-2 pr-3 font-mono">{r.label_code ?? 'needs a label'}</td>
                      <td className="py-2 pr-3">{r.owner_name}</td>
                      <td className="py-2">{timeIn(site.timezone, r.window_starts_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      ))}
      {rows.length === 0 && (
        <p className="text-muted">Nothing booked for collection on this day.</p>
      )}
    </div>
  );
}
