import {
  agreementToAccept,
  binTitle,
  DELIVERY_AT_THE_DOOR,
  deliveryLeft,
  deliveryPriceLine,
  getBinsToDeliver,
  getLastAddress,
  getMyOpenDelivery,
  getPickupDates,
  listSites,
  needsCard,
  pickupDaysToOffer,
  siteLabel,
  type Delivery,
} from '@storage/api';
import { dayName, firstName, formatCents } from '@storage/core';
import { CardFirst } from '@/components/card-first';
import { ToTransfer } from '@/components/to-transfer';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose, type Whose } from '@/lib/whose';
import { BookDelivery } from './book-form';
import { CancelForm } from './cancel-form';

type Db = Awaited<ReturnType<typeof requireSignedIn>>['supabase'];

/** Whole bins to the door: the delivery that is booked, or the form for one. The same as in the app. */
export default async function DeliveriesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/deliveries');
  if (!customer) return null;
  const { of, done, card, bin } = await searchParams;
  const whose = await loadWhose(supabase, profile.id, of);
  const { team, ownerId, canManage } = whose;
  // The home address is on a delivery, so it is not for someone with only some places.
  const hidden = team && !team.everything;
  const open = hidden ? null : await getMyOpenDelivery(supabase, ownerId);

  return (
    <div className="max-w-2xl">
      <ToTransfer of={whose.of} />
      <h1 className="font-display text-3xl font-bold">
        {hidden
          ? 'Deliveries'
          : open || !canManage
            ? `${team ? `${firstName(team.owner_name)}’s` : 'Your'} delivery`
            : 'Have a bin delivered'}
      </h1>
      <WhoseThings href="/deliveries" whose={whose} />
      {done === 'booked' && open && (
        <p role="status" className="mt-4 rounded-xl bg-green-tint p-4">
          Booked for {dayName(open.delivery_date)}.
        </p>
      )}
      {done === 'cancelled' && !open && !hidden && (
        <p role="status" className="mt-4 rounded-xl bg-green-tint p-4">
          Delivery cancelled. Everything stays stored.
        </p>
      )}
      {hidden ? (
        <p className="mt-4">
          You see only some of what {team.owner_name} has, so their deliveries are not shown here.
        </p>
      ) : open ? (
        <OpenDelivery delivery={open} whose={whose} />
      ) : canManage ? (
        <NewDelivery
          db={supabase}
          whose={whose}
          cardSaved={card === 'saved'}
          bin={typeof bin === 'string' ? bin : undefined}
        />
      ) : (
        <p className="mt-4">No delivery is booked. {team?.owner_name} can book one.</p>
      )}
    </div>
  );
}

function OpenDelivery({ delivery, whose }: { delivery: Delivery; whose: Whose }) {
  const { team, canManage } = whose;
  const day = dayName(delivery.delivery_date);
  return (
    <>
      <p className="mt-4 text-lg">
        <strong>{day}</strong> · {delivery.address}
      </p>
      {delivery.notes && <p className="mt-1">For the driver: {delivery.notes}</p>}
      <p className="mt-1 text-muted">{DELIVERY_AT_THE_DOOR}</p>
      {delivery.price_cents > 0 && (
        <p className="mt-1">
          {formatCents(delivery.price_cents)} for the delivery, on {team ? 'their' : 'your'} monthly
          bill once we have been.
        </p>
      )}
      <ul className="mt-6 divide-y divide-line rounded-xl border border-line bg-white px-4">
        {delivery.bins.map((b) => (
          <li key={b.location_id} className="flex flex-wrap items-baseline gap-x-4 py-3">
            <span className="flex-1 font-semibold">{binTitle(b)}</span>
            <span className="text-sm text-muted">
              {b.loaded_at ? 'In the van' : `Comes on ${day}`}
            </span>
          </li>
        ))}
      </ul>
      {deliveryLeft(delivery) ? (
        <p className="mt-6">It is on its way, so it cannot be cancelled here.</p>
      ) : (
        canManage && <CancelForm id={delivery.id} day={day} of={whose.of} />
      )}
    </>
  );
}

async function NewDelivery({
  db,
  whose,
  cardSaved,
  bin,
}: {
  db: Db;
  whose: Whose;
  cardSaved: boolean;
  bin?: string;
}) {
  const { team, ownerId } = whose;
  const [bins, all, address, noCard, agreement] = await Promise.all([
    getBinsToDeliver(db, ownerId),
    listSites(db),
    getLastAddress(db, ownerId).catch(() => null),
    // Only the owner can see these. For someone on their team, the database checks when booking.
    team ? false : needsCard(db, ownerId),
    team ? null : agreementToAccept(db, ownerId),
  ]);
  const sites = await Promise.all(
    all
      .filter((s) => bins.some((b) => b.site_id === s.id))
      .map(async (s) => {
        const here = bins.filter((b) => b.site_id === s.id);
        const dates = await getPickupDates(db, s.id, pickupDaysToOffer(s));
        return {
          id: s.id,
          label: siteLabel(s, all),
          days: dates.map((date) => ({ date, label: dayName(date) })),
          price: deliveryPriceLine(here[0]?.price_cents ?? 0, team?.owner_name),
          bins: here,
        };
      }),
  );
  if (sites.length === 0)
    return (
      <p className="mt-4 rounded-xl border border-line bg-white p-6">
        Nothing of {team ? 'theirs' : 'yours'} is in a bin that we can bring right now.
      </p>
    );
  return (
    <>
      <p className="mt-4">
        We bring whole bins from storage to {team ? 'their' : 'your'} door. Things in them that are
        for sale come off sale. {DELIVERY_AT_THE_DOOR}
      </p>
      {noCard ? (
        <CardFirst from="deliveries" saved={cardSaved} />
      ) : (
        <BookDelivery
          key={ownerId}
          sites={sites}
          chosen={bin}
          address={address ?? ''}
          agreement={agreement?.version}
          ownerId={team?.owner_id}
          of={whose.of}
        />
      )}
    </>
  );
}
