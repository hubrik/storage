import {
  agreementToAccept,
  getLastPickupAddress,
  getMyOpenPickup,
  getPickupDates,
  getPickupPrice,
  listMyItems,
  listSites,
  needsCard,
  photoUrls,
  pickupDaysToOffer,
  pickupPriceLine,
  siteLabel,
  thingsToCollect,
  type Pickup,
} from '@storage/api';
import {
  count,
  dayName,
  firstName,
  formatCents,
  MAX_PICKUP_THINGS,
  SIZE_LABELS,
} from '@storage/core';
import { AddPhoto } from '@/components/add-photo';
import { CardButton } from '@/components/card-button';
import { RefreshSoon } from '@/components/refresh-soon';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose, type Whose } from '@/lib/whose';
import { ThingPhoto } from '../stuff/thing-photo';
import { BookForm } from './book-form';
import { CancelForm } from './cancel-form';

type Db = Awaited<ReturnType<typeof requireSignedIn>>['supabase'];

/** The pickup a customer has booked, or the form to book one. The same as Pickup in the app. */
export default async function PickupsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/pickups');
  if (!customer) return null;
  const { of, done, card } = await searchParams;
  const whose = await loadWhose(supabase, profile.id, of);
  const { team, ownerId, canManage } = whose;
  // The home address is on a pickup, so it is not for someone with only some places.
  const hidden = team && !team.everything;
  const open = hidden ? null : await getMyOpenPickup(supabase, ownerId);
  const heading =
    open || !canManage
      ? `${team ? `${firstName(team.owner_name)}’s` : 'Your'} pickup`
      : 'Book a pickup';

  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-3xl font-bold">{hidden ? 'Pickups' : heading}</h1>
      <WhoseThings href="/pickups" whose={whose} />
      {done === 'booked' && open && (
        <p role="status" className="mt-4 rounded-xl bg-green-tint p-4">
          Booked for {dayName(open.pickup_date)}. Add photos below if you like.
        </p>
      )}
      {done === 'cancelled' && !open && !hidden && (
        <p role="status" className="mt-4 rounded-xl bg-green-tint p-4">
          Pickup cancelled. Your list is kept below for next time.
        </p>
      )}
      {hidden ? (
        <p className="mt-4">
          {team.owner_name} shared only some places with you, so their pickups are not shown here.
        </p>
      ) : open ? (
        <OpenPickup db={supabase} pickup={open} whose={whose} />
      ) : canManage ? (
        <NewPickup db={supabase} whose={whose} cardSaved={card === 'saved'} />
      ) : (
        <p className="mt-4">No pickup is booked. {team?.owner_name} can book one.</p>
      )}
    </div>
  );
}

async function OpenPickup({ db, pickup, whose }: { db: Db; pickup: Pickup; whose: Whose }) {
  const { team, canManage } = whose;
  const [urls, items] = await Promise.all([
    photoUrls(
      db,
      pickup.pickup_items.flatMap(({ item }) => item.photos[0]?.storage_path ?? []),
    ).catch((): Record<string, string> => ({})),
    listMyItems(db, whose.ownerId),
  ]);
  const later = items.filter((i) => i.to_storage_at).length;
  return (
    <>
      <p className="mt-4 text-lg">
        <strong>{dayName(pickup.pickup_date)}</strong> · {pickup.address}
      </p>
      {pickup.notes && <p className="mt-1">For the driver: {pickup.notes}</p>}
      <p className="mt-1 text-muted">
        A driver labels and photographs each thing at the door.{' '}
        {team ? `${team.owner_name} confirms` : 'You confirm'} the count.
      </p>
      {pickup.price_cents > 0 && (
        <p className="mt-1">
          {formatCents(pickup.price_cents)} for the pickup, on {team ? 'their' : 'your'} monthly
          bill.
        </p>
      )}
      <h2 className="mt-8 font-display text-xl font-bold">{team ? 'Their' : 'Your'} things</h2>
      <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-white px-4">
        {pickup.pickup_items.map(({ item }) => {
          const path = item.photos[0]?.storage_path;
          const name = item.title ?? 'this thing';
          return (
            <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <ThingPhoto url={path && urls[path]} group="other" className="size-14 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold break-words">{item.title}</p>
                {item.size_category && (
                  <p className="text-sm text-muted">{SIZE_LABELS[item.size_category]}</p>
                )}
              </div>
              {!path && canManage && (
                <AddPhoto
                  itemId={item.id}
                  label="Add photo"
                  name={`Photo of ${name}`}
                  of={name}
                  done="Photo added."
                />
              )}
            </li>
          );
        })}
      </ul>
      {later > 0 && (
        <p className="mt-3 text-muted">
          {count(later, 'more thing')} on your pickup list {later === 1 ? 'goes' : 'go'} with the
          next pickup, because this one is booked already.
        </p>
      )}
      {canManage && (
        <CancelForm id={pickup.id} day={dayName(pickup.pickup_date)} of={team?.owner_id} />
      )}
    </>
  );
}

async function NewPickup({ db, whose, cardSaved }: { db: Db; whose: Whose; cardSaved: boolean }) {
  const { team, ownerId } = whose;
  const [all, items, address, noCard, agreement] = await Promise.all([
    listSites(db),
    listMyItems(db, ownerId),
    getLastPickupAddress(db, ownerId).catch(() => null),
    // Only the owner can see these. For someone on their team, the database checks when booking.
    team ? false : needsCard(db, ownerId),
    team ? null : agreementToAccept(db, ownerId),
  ]);
  const toCollect = thingsToCollect(items);
  const offered = all.filter((s) => s.pickup_weekdays.length > 0);
  const sites = await Promise.all(
    offered.map(async (s) => {
      const [dates, price] = await Promise.all([
        getPickupDates(db, s.id, pickupDaysToOffer(s)),
        getPickupPrice(db, s.id),
      ]);
      return {
        id: s.id,
        label: siteLabel(s, offered),
        days: dates.map((date) => ({ date, label: dayName(date) })),
        price: pickupPriceLine(price, team?.owner_name),
      };
    }),
  );

  return (
    <>
      <p className="mt-4">
        We come to {team ? 'the' : 'your'} door on pickup day, label everything and take it to our
        storage.
        {team && ` ${team.owner_name} pays for what you send. The things are theirs.`}
      </p>
      {sites.length === 0 ? (
        <p className="mt-4 rounded-xl border border-line bg-white p-6">
          We are not booking pickups right now.
        </p>
      ) : noCard ? (
        <section className="mt-6 rounded-xl border border-line bg-white p-5">
          <h2 className="font-display text-xl font-bold">First, a card for your bill</h2>
          {cardSaved ? (
            <>
              <RefreshSoon />
              <p role="status" className="mt-2">
                Waiting for Stripe to tell us about your card. This page goes on by itself. If it
                stays like this for more than a minute, add the card again.
              </p>
            </>
          ) : (
            <p className="mt-2">
              Nothing is charged now. On the first of each month we charge what your sales do not
              cover.
            </p>
          )}
          <CardButton from="pickups" change={cardSaved} />
        </section>
      ) : (
        <BookForm
          key={ownerId}
          sites={sites}
          address={address ?? ''}
          kept={toCollect.slice(0, MAX_PICKUP_THINGS)}
          later={Math.max(0, toCollect.length - MAX_PICKUP_THINGS)}
          agreement={agreement?.version}
          ownerId={team?.owner_id}
        />
      )}
    </>
  );
}
