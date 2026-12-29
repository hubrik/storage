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
  pickupWhen,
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
  OFFICE_TZ,
  SIZE_LABELS,
} from '@storage/core';
import Link from 'next/link';
import { AddPhoto } from '@/components/add-photo';
import { CardFirst } from '@/components/card-first';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose, withOf, type Whose } from '@/lib/whose';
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
  const word = open?.window ? 'drop-off' : 'pickup';
  const heading =
    open || !canManage
      ? `${team ? `${firstName(team.owner_name)}’s` : 'Your'} ${word}`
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
          You see only some of what {team.owner_name} has, so their pickups and drop-offs are not
          shown here.
        </p>
      ) : open ? (
        <OpenPickup db={supabase} pickup={open} whose={whose} />
      ) : canManage ? (
        <NewPickup
          aiTeam={profile.ai_team}
          db={supabase}
          whose={whose}
          cardSaved={card === 'saved'}
        />
      ) : (
        <p className="mt-4">No pickup is booked. {team?.owner_name} can book one.</p>
      )}
    </div>
  );
}

async function OpenPickup({ db, pickup, whose }: { db: Db; pickup: Pickup; whose: Whose }) {
  const { team, canManage } = whose;
  const [urls, items, sites] = await Promise.all([
    photoUrls(
      db,
      pickup.pickup_items.flatMap(({ item }) => item.photos[0]?.storage_path ?? []),
    ).catch((): Record<string, string> => ({})),
    listMyItems(db, whose.ownerId),
    pickup.window ? listSites(db) : [],
  ]);
  // A drop-off is booked in the app. Its time is on the clock where our storage is.
  const when = pickupWhen(
    pickup,
    sites.find((s) => s.id === pickup.site_id)?.timezone ?? OFFICE_TZ,
  );
  const later = items.filter((i) => i.to_storage_at).length;
  return (
    <>
      <p className="mt-4 text-lg">
        <strong>{when}</strong> · {pickup.address}
      </p>
      {pickup.notes && (
        <p className="mt-1">
          For {pickup.window ? 'us' : 'the driver'}: {pickup.notes}
        </p>
      )}
      <p className="mt-1 text-muted">
        {pickup.window
          ? 'You bring your things to us. We label and photograph each thing with you.'
          : 'A driver labels and photographs each thing at the door.'}{' '}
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
          next one, because this one is booked already.
        </p>
      )}
      {canManage && (
        <CancelForm
          id={pickup.id}
          what={pickup.window ? 'drop-off' : 'pickup'}
          day={dayName(pickup.pickup_date)}
          of={whose.of}
        />
      )}
    </>
  );
}

async function NewPickup({
  db,
  whose,
  cardSaved,
  aiTeam,
}: {
  db: Db;
  whose: Whose;
  cardSaved: boolean;
  aiTeam: boolean | null;
}) {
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
        <CardFirst from="pickups" saved={cardSaved} />
      ) : (
        <>
          {items.some((i) => i.in_own_place && !i.to_storage_at) && (
            <p className="mt-2">
              Something at home that should come too?{' '}
              <Link href={withOf('/places', whose.of)} className="font-semibold underline">
                Pick it from {team ? 'their' : 'your'} places
              </Link>{' '}
              first, and it is on the list below.
            </p>
          )}
          <BookForm
            key={ownerId}
            sites={sites}
            address={address ?? ''}
            kept={toCollect.slice(0, MAX_PICKUP_THINGS)}
            later={Math.max(0, toCollect.length - MAX_PICKUP_THINGS)}
            agreement={agreement?.version}
            aiTeam={aiTeam}
            ownerId={team?.owner_id}
            of={whose.of}
            shared={whose.current.team !== null}
          />
        </>
      )}
    </>
  );
}
