import {
  askToDelete,
  binTitle,
  canDelete,
  canSellMyself,
  categoryName,
  collectAt,
  deliveryOf,
  describeItem,
  EBAY,
  ebayPage,
  ebayTerms,
  getBinsToDeliver,
  galleryPhotos,
  getCollectionSlots,
  getHomePlan,
  getHomeSaleRules,
  getItemSite,
  getMyBookings,
  getMyItem,
  getOwnEbay,
  getOwnEbayListing,
  getSaleRules,
  homeSaleOf,
  itemName,
  listCategories,
  listMarketplaces,
  marketName,
  listOwnPlaces,
  listPlacesForThing,
  mayChangeOwnPlaces,
  OUR_SHOP,
  photoUrls,
  placeName,
  receiptUrls,
  sellerShare,
  smallest,
  soldText,
  startHomeListing,
  startingPrices,
  whoseThing,
  type Category,
  type MyItem,
} from '@storage/api';
import {
  conditionInfo,
  dayName,
  firstName,
  formatCents,
  makeText,
  OFFICE_TZ,
  placeLine,
  boughtText,
  priceText,
  priceToPost,
  SIZE_LABELS,
  tagText,
  thingCanUseLabel,
  windowLabel,
  siteNotes,
  wordsForAnySite,
  wordsToPost,
} from '@storage/core';
import { statusColors } from '@/lib/status-colors';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { AddPhoto } from '@/components/add-photo';
import { Part } from '@/components/part';
import { requireSignedIn } from '@/lib/auth';
import { myOpenings } from '@/lib/openings';
import { allOf, whoseIs, withOf } from '@/lib/whose';
import { MoveThings } from '../../places/move-things';
import { placesForThing } from '../../places/places-for-things';
import { DeleteThing } from '../delete-thing';
import { ThingDetails } from '../details-form';
import { GiveThing } from '../give-thing';
import { Receipts } from '../receipts';
import { LabelThing } from '../label-thing';
import { SellMyself, type Selling } from '../sell-myself';
import { ThingChoice, type Sale } from '../thing-choice';
import { ThingGallery } from '../thing-gallery';
import { ThingPhoto } from '../thing-photo';
import { ThingTags } from '../thing-tags';

type Db = Awaited<ReturnType<typeof requireSignedIn>>['supabase'];
type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ebay?: string | string[] }>;
};

/** Null for the team, who have no things of their own: the frame around the page says so. */
const loadThing = cache(async (param: string) => {
  const id = z.uuid().safeParse(param);
  const { supabase, profile, customer } = await requireSignedIn(
    id.success ? `/stuff/${id.data}` : '/stuff',
  );
  if (!customer) return null;
  if (!id.success) notFound();
  const item = await getMyItem(supabase, id.data).catch((e: unknown) => {
    // Not there, or not theirs to see.
    if (e && typeof e === 'object' && 'code' in e && e.code === 'PGRST116') notFound();
    throw e;
  });
  return { supabase, item, userId: profile.id, aiAllowed: profile.ai_allowed };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const thing = await loadThing((await params).id);
  return { title: thing ? itemName(thing.item) : 'My stuff' };
}

const CHOICE_STATUS: Partial<Record<MyItem['status'], Sale['status']>> = {
  stored: 'stored',
  for_sale: 'for_sale',
  return_requested: 'coming',
  ready: 'ready',
};

/** What selling it or bringing it home needs to know. Null when neither is possible. */
async function loadSale(
  db: Db,
  item: MyItem,
  rules: Awaited<ReturnType<typeof getSaleRules>>,
  owner: string | undefined,
): Promise<Sale | null> {
  const status = CHOICE_STATUS[item.status];
  // In a place of their own: we do not have it, so we cannot sell it or bring it.
  if (!status || item.in_own_place || deliveryOf(item)) return null;
  const [open, bookings, site, bins] = await Promise.all([
    getCollectionSlots(db, item.id),
    getMyBookings(db),
    getItemSite(db, item.id),
    // Without it, there is just no link to have the bin delivered.
    getBinsToDeliver(db, item.owner_id).catch(() => []),
  ]);
  const bin = bins.find((b) => b.id === item.location?.id);
  // Times are on the clock where the thing is.
  const timeZone = site?.timezone ?? OFFICE_TZ;
  const booking = bookings.find((b) => b.items.some((i) => i.item_id === item.id));
  const start = startingPrices(item);
  return {
    id: item.id,
    name: itemName(item),
    status,
    price: start.price,
    lowest: start.floor,
    minPrice: rules.minPrice,
    commissionBps: rules.commissionBps,
    place: placeName(item),
    city: site?.city ?? null,
    collectAt: collectAt(site),
    slots: open
      // The current time is not a change of time.
      .filter((s) => Date.parse(s.starts_at) !== Date.parse(booking?.window.starts_at ?? ''))
      .map((s) => ({ id: s.id, label: windowLabel(s, timeZone), left: s.spots_left })),
    delivery: bin && {
      href: `/deliveries?${new URLSearchParams({ ...(owner ? { of: item.owner_id } : {}), bin: bin.id })}`,
      bin: binTitle(bin),
      price: bin.price_cents > 0 ? formatCents(bin.price_cents) : null,
    },
    booking: booking && {
      id: booking.id,
      label: windowLabel(booking.window, timeZone),
      things: booking.items.length,
    },
    owner: owner && firstName(owner),
  };
}

/** What selling it themselves on another site needs. Null when there is nothing to say about that. */
async function loadSelling(
  db: Db,
  item: MyItem,
  urls: Record<string, string>,
  userId: string,
  back: string | string[] | undefined,
  categories: Category[],
): Promise<Selling | null> {
  const open = canSellMyself(item);
  const sale = homeSaleOf(item);
  const inShop = open || !!sale;
  if (!inShop && !item.own_sale && item.posts.length === 0) return null;
  const [sites, rules, own, listing, plan] = await Promise.all([
    open ? listMarketplaces(db) : [],
    inShop ? getHomeSaleRules(db) : null,
    getOwnEbay(db),
    getOwnEbayListing(db, item.id),
    getHomePlan(db, userId),
  ]);
  const price = priceToPost(item);
  const words = wordsForAnySite(item);
  const ebaySite = sites.find((s) => s.slug === EBAY);
  return {
    id: item.id,
    posts: item.posts.map((p) => ({
      id: p.id,
      slug: p.marketplace,
      name: marketName(p) ?? '',
      typed: p.site_name,
    })),
    sold: item.own_sale && soldText(item.own_sale),
    open,
    sites: sites.map((s) => ({
      slug: s.slug,
      name: s.name,
      url: s.post_url,
      tip: s.tip,
      notes: siteNotes(s, words, galleryPhotos(item).length),
      photos: s.photos_max,
    })),
    words,
    ebayWords: ebaySite ? wordsToPost(item, ebaySite) : words,
    price: price === null ? null : { text: priceText(price), ours: item.list_price === null },
    photos: galleryPhotos(item).flatMap((p, n) => {
      const url = urls[p.storage_path];
      return url ? [`${url}&download=photo-${n + 1}.jpg`] : [];
    }),
    ebay:
      own.possible || listing
        ? {
            account: own.account && {
              username: own.account.username,
              postalCode: own.account.postal_code,
              reconnect: own.account.must_reconnect,
            },
            listing: listing && {
              url: ebayPage(listing),
              terms: ebayTerms(listing),
              ending: listing.state === 'ending',
              error: listing.error,
              price: listing.price_cents,
              mail: listing.mail_cents,
              pickup: listing.pickup,
            },
            plan: plan.unlimited,
          }
        : null,
    back: back === 'connected' || back === 'failed' || back === 'no' ? back : null,
    shop: rules && {
      rules,
      listing: item.home_listing,
      sale: sale ?? null,
      start: startHomeListing(item),
      category: item.category,
      condition: item.condition,
      categories,
      photos: item.photos.length,
    },
    mayUndo: !item.own_sale || item.own_sale.marketplace !== OUR_SHOP || !!sale?.refunded_at,
  };
}

/** One thing: its photos and details, and what should happen to it. */
export default async function ThingPage({ params, searchParams }: Props) {
  const thing = await loadThing((await params).id);
  if (!thing) return null;
  const { supabase, item, userId, aiAllowed } = thing;
  const { ebay: back } = await searchParams;
  const photos = galleryPhotos(item);
  const holder = item.location?.owner_id;
  const [urls, categories, places, goesIn, whose, belongs, rules, on, receipts] = await Promise.all(
    [
      photoUrls(supabase, [...new Set(photos.flatMap((p) => [p.storage_path, smallest(p)]))]).catch(
        (): Record<string, string> => ({}),
      ),
      listCategories(supabase),
      holder ? listOwnPlaces(supabase, holder) : [],
      item.in_own_place ? listPlacesForThing(supabase, item.id) : [],
      whoseIs(supabase, userId, item),
      whoseThing(supabase, item.id),
      getSaleRules(supabase),
      // Of someone else's account that cannot be read. The database checks when it is moved.
      item.in_own_place && item.owner_id === userId ? mayChangeOwnPlaces(supabase, userId) : true,
      receiptUrls(
        supabase,
        item.receipts.map((r) => r.storage_path),
      ).catch((): Record<string, string> => ({})),
    ],
  );
  const shown = photos.filter((p) => urls[p.storage_path]);
  const { group, label, meta } = describeItem(item);
  const { fg, bg } = statusColors[group];
  const name = itemName(item);
  // Someone else, whose account it is in. What the team shares can be in their own.
  const owner =
    item.owner_id === userId
      ? undefined
      : (whose.team?.owner_name ?? belongs?.whose ?? 'Someone else');
  const theirs = !['sold', 'handed_over', 'returned'].includes(item.status);
  // Someone on the owner's team may only be allowed to look, or to move it.
  const canManage = belongs?.can_change ?? false;
  const canMove = theirs && item.in_own_place && belongs?.can_move && on;
  const goesTo = belongs?.goes_to ?? [];
  const sale = canManage ? await loadSale(supabase, item, rules, owner) : null;
  const open = await myOpenings();
  const selling =
    canManage && open.selling
      ? await loadSelling(supabase, item, urls, userId, back, categories)
      : null;
  const at = item.location;
  const delivery = deliveryOf(item);

  // Whose it is has a part of its own, unless there is nothing to change about that.
  const showWhose = !!belongs && (goesTo.length > 0 || (canManage && !!belongs.whose));
  const isAt = item.in_own_place && places.find((p) => p.id === at?.id);
  const around = isAt && placeLine(places, isAt.parent_id);
  // A thing in a bin is found by the label of the bin.
  const canLabel = canManage && canMove && at && at.kind !== 'bin' && at.kind !== 'spot';

  const known: [string, React.ReactNode][] = [
    ['Belongs to', !showWhose && belongs?.whose],
    [owner ? 'Price' : 'Your price', item.list_price != null && formatCents(item.list_price)],
    // Not for someone who only looks.
    ['Lowest price', canManage && item.floor_price != null && formatCents(item.floor_price)],
    ['Replacement cost', item.replacement_cost != null && formatCents(item.replacement_cost)],
    ['Category', categoryName(categories, item.category, item.kind)],
    [
      'Brand and model',
      makeText({ brand: item.brand ?? undefined, model: item.model ?? undefined }),
    ],
    // Whoever may change them has the buttons.
    ['Tags', !(canManage && theirs) && tagText(item.tags)],
    ['Colour', item.color],
    ['Size', item.size_category && SIZE_LABELS[item.size_category]],
    ['Condition', item.condition && conditionInfo(item.condition).label],
    ['Marks and faults', item.condition_note],
    ['Serial number', item.insurance?.serial_number],
    ['Bought', item.insurance?.bought_on && boughtText(item.insurance.bought_on)],
    ['Notes', item.description],
  ];

  const facts = (
    <dl className="w-full divide-y divide-line border-y border-line empty:hidden">
      {known.map(
        ([term, value]) =>
          value && (
            <div key={term} className="grid grid-cols-[8.5rem_1fr] gap-3 py-3">
              <dt className="text-sm text-muted">{term}</dt>
              <dd className="break-words whitespace-pre-line">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );

  const parts = [
    canManage && theirs && <ThingTags key="tags" id={item.id} tags={item.tags} />,
    !['sold', 'handed_over'].includes(item.status) && (
      <Part key="where" icon="home" title="Where it is">
        {isAt ? (
          <p>
            <Link href={`/places/${isAt.id}`} className="font-semibold underline">
              {isAt.name}
            </Link>
            {around && <span className="block text-sm text-muted">{around}</span>}
          </p>
        ) : (
          <p>{placeName(item) ?? (item.in_own_place ? 'In no place yet' : label)}</p>
        )}
        {canMove && (
          <div className="mt-4">
            <MoveThings
              canMove
              things={[
                {
                  id: item.id,
                  name,
                  oversized: item.size_category === 'oversized',
                  listed: item.to_storage_at !== null,
                  canSend: canManage,
                },
              ]}
              storage={open.storage}
              places={placesForThing(goesIn, at?.id ?? null)}
              pickupHref={withOf('/pickups', whose.of)}
            />
          </div>
        )}
        {canLabel && (
          <div className="mt-4 border-t border-line pt-4">
            {thingCanUseLabel(item) && <p className="mb-2">Is this a large item?</p>}
            <LabelThing id={item.id} name={name} hasLabel={item.label_id !== null} />
          </div>
        )}
      </Part>
    ),
    selling && <SellMyself key="sell" thing={selling} />,
    showWhose && (
      <Part key="whose" icon="person" title="Whose it is">
        <p className="mb-4 last:mb-0">
          {belongs.whose ? `It belongs to ${belongs.whose}.` : 'It is yours.'}
        </p>
        {goesTo.length > 0 && (
          // Afresh for each owner, so that nothing stays chosen.
          <GiveThing
            key={`${item.owner_id} ${item.shared}`}
            id={item.id}
            name={name}
            goesTo={goesTo}
            userId={userId}
          />
        )}
      </Part>
    ),
    ((canManage && theirs) || known.some(([, value]) => value)) && (
      <Part key="about" icon="info" title="About it">
        {canManage && theirs ? (
          <ThingDetails
            id={item.id}
            details={{
              title: item.title ?? '',
              description: item.description ?? '',
              category: item.category ?? '',
              kind: item.kind ?? '',
              brand: item.brand ?? '',
              model: item.model ?? '',
              color: item.color ?? '',
              condition: item.condition ?? '',
              conditionNote: item.condition_note ?? '',
              price: item.list_price == null ? '' : priceText(item.list_price),
              lowest: item.floor_price == null ? '' : priceText(item.floor_price),
              replacement: item.replacement_cost == null ? '' : priceText(item.replacement_cost),
              serial: item.insurance?.serial_number ?? '',
              bought: item.insurance?.bought_on ? boughtText(item.insurance.bought_on) : '',
            }}
            categories={categories}
            minPrice={rules.minPrice}
            checked={item.listed_at != null}
            priced={item.status !== 'for_sale'}
            own={item.in_own_place}
            estimate={item.estimated_value}
            canSuggest={rules.canSuggest}
            aiAllowed={aiAllowed}
          >
            {facts}
          </ThingDetails>
        ) : (
          facts
        )}
      </Part>
    ),
    ((canManage && theirs) || item.receipts.length > 0) && (
      <Part key="receipts" icon="receipt" title="Receipts">
        <Receipts
          itemId={item.id}
          receipts={item.receipts.map((r) => ({ ...r, url: receipts[r.storage_path] }))}
          canChange={canManage && theirs}
        />
      </Part>
    ),
    canManage && canDelete(item) && (
      <DeleteThing key="delete" id={item.id} ask={askToDelete([item])} />
    ),
  ];
  const choice = sale && <ThingChoice key="choice" thing={sale} />;
  // What is on its way asks for a time first. Otherwise it comes last, as in the app.
  const comingHome = sale?.status === 'coming' || sale?.status === 'ready';

  return (
    <>
      <Link href="/stuff" className="inline-flex min-h-11 items-center underline">
        {allOf(whose.all)}
      </Link>
      <div className="mt-2 grid gap-8 lg:grid-cols-[3fr_2fr]">
        <div>
          {shown.length > 0 ? (
            <ThingGallery
              id={item.id}
              title={name}
              photos={shown.map((p) => ({
                id: p.id,
                url: urls[p.storage_path]!,
                small: urls[smallest(p)] ?? urls[p.storage_path]!,
              }))}
              main={photos[0]!.id}
              canChange={canManage && theirs}
            />
          ) : (
            <ThingPhoto group={group} className="aspect-[4/3] w-full rounded-xl" />
          )}
          {canManage && theirs && (
            <AddPhoto
              itemId={item.id}
              label="Add a photo"
              name="Your photo"
              done="Photo added."
              camera
            />
          )}
        </div>
        <div>
          <h1 className="font-display text-3xl font-bold">{name}</h1>
          {theirs && item.estimated_value != null && (
            <p className="mt-1 text-muted">
              {item.estimated_value === 0
                ? 'We estimate it would not sell for much'
                : `Estimated value ${formatCents(item.estimated_value)}`}
            </p>
          )}
          <p className="mt-3 flex flex-wrap items-center gap-3">
            <span
              className="rounded-full px-3 py-1 text-sm font-semibold"
              style={{ color: fg, background: bg }}
            >
              {label}
            </span>
            {group !== 'stored' && group !== 'other' && <span className="text-muted">{meta}</span>}
          </p>
          {item.status === 'for_sale' && !item.listed_at && (
            <p className="mt-4 rounded-xl bg-sale-tint p-4">
              We are checking it and taking photos. We tell you when it is in the shop.
            </p>
          )}
          {!item.own_sale &&
            (item.status === 'sold' || item.status === 'handed_over') &&
            item.list_price != null && (
              <p className="mt-4 rounded-xl bg-green-tint p-4">
                Sold for {formatCents(item.list_price)}. After the {rules.commissionBps / 100}%
                selling fee, {formatCents(sellerShare(item.list_price, rules.commissionBps))} comes
                off {owner ? 'their' : 'your'} bill.
              </p>
            )}
          <div className="mt-5 flex flex-col gap-5">
            {delivery && (
              <section className="rounded-xl border border-line bg-white p-5">
                <h2 className="font-display text-xl font-bold">Coming home</h2>
                <p className="mt-2">
                  {item.status === 'ready'
                    ? `It is in the van, on its way to ${owner ? 'their' : 'your'} door.`
                    : `We bring it to ${owner ? 'their' : 'your'} door on ${dayName(delivery.delivery_date)}, with everything in ${placeName(item) ?? 'its bin'}.`}
                </p>
                <Link
                  href={withOf('/deliveries', whose.of)}
                  className="mt-2 inline-flex min-h-11 items-center font-semibold underline"
                >
                  See the delivery
                </Link>
              </section>
            )}
            {/* In one list, so that what it says stays when it goes from last to first. */}
            {(comingHome ? [choice, ...parts] : [...parts, choice]).filter(Boolean)}
          </div>
          {theirs && !canManage && (
            <p className="mt-4 text-sm text-muted">
              {whose.team || !owner
                ? `${owner ?? 'Its owner'} lets you look at this. Ask them if something should change.`
                : `This belongs to ${owner}. Ask them if something should change.`}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
