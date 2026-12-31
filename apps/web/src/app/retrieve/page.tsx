import {
  collectAt,
  getRetrievable,
  getVisitTimes,
  itemName,
  siteClock,
  siteLabel,
  whoseTitle,
} from '@storage/api';
import { windowLabel } from '@storage/core';
import Link from 'next/link';
import { ToTransfer } from '@/components/to-transfer';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose } from '@/lib/whose';
import { RetrieveForm } from './form';

/** Collect things from our storage: which ones, and when. The same as Retrieve in the app. */
export default async function RetrievePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/retrieve');
  if (!customer) return null;
  const { of, done } = await searchParams;
  const whose = await loadWhose(supabase, profile.id, of);
  const { current, canManage } = whose;
  const owner = current.name;
  const { things, booked, items, sites } = await getRetrievable(
    supabase,
    whose.ownerId,
    current.shared,
  );
  const when = (window: (typeof booked)[number]['window']) =>
    windowLabel(window, siteClock(sites, window.site_id));
  const justBooked = booked.find((b) => b.id === done);
  // One visit is to one place.
  const places = await Promise.all(
    [...new Set(things.map((t) => t.siteId))].map(async (id) => {
      const site = sites.find((s) => s.id === id);
      const times = canManage ? await getVisitTimes(supabase, id) : [];
      return {
        id,
        label: site ? siteLabel(site, sites) : '',
        at: site?.address ? collectAt(site) : '',
        times: times.map((t) => ({
          id: t.id,
          label: windowLabel(t, siteClock(sites, id)),
          left: t.spots_left,
        })),
      };
    }),
  );

  return (
    <div className="max-w-2xl">
      <ToTransfer of={whose.of} />
      <h1 className="font-display text-3xl font-bold">
        {current.team !== null || owner
          ? `Retrieve ${whoseTitle(current, 'things').replace('Our', 'our')}`
          : 'Retrieve your things'}
      </h1>
      <WhoseThings href="/retrieve" whose={whose} />
      {justBooked && (
        <p role="status" className="mt-4 rounded-xl bg-green-tint p-4">
          Booked for {when(justBooked.window)}.
        </p>
      )}
      {booked.length > 0 && (
        <section className="mt-6">
          <h2 className="font-display text-xl font-bold">Booked</h2>
          <p className="mt-1 text-muted">
            We have these ready for you. Open one to change the time, or to keep it stored.
          </p>
          {booked.map((b) => (
            <div key={b.id} className="mt-4">
              <p className="font-semibold">
                {when(b.window)}
                {collectAt(sites.find((s) => s.id === b.window.site_id) ?? null)}
              </p>
              <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-white px-4">
                {b.items.map(({ item_id }) => {
                  const item = items.find((i) => i.id === item_id);
                  return (
                    item && (
                      <li key={item_id}>
                        <Link
                          href={`/stuff/${item_id}`}
                          className="flex min-h-12 items-center py-2 font-semibold break-words underline"
                        >
                          {itemName(item)}
                        </Link>
                      </li>
                    )
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      )}
      {!canManage ? (
        booked.length === 0 && <p className="mt-4">No time is booked. {owner} can book one.</p>
      ) : things.length === 0 ? (
        <p className="mt-6">
          {booked.length > 0 ? 'Nothing else' : 'Nothing'} of {owner ? 'theirs' : 'yours'} is in our
          storage to collect{booked.length > 0 ? '' : ' right now'}.
        </p>
      ) : (
        <RetrieveForm
          // Nothing picked is left after booking, or when other things are shown.
          key={`${current.key} ${justBooked?.id}`}
          places={places}
          things={things.map((t) => ({
            id: t.item.id,
            siteId: t.siteId,
            name: t.name,
            place: t.place,
            forSale: t.item.status === 'for_sale',
          }))}
          of={whose.of}
        />
      )}
    </div>
  );
}
