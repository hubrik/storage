// How a customer's things are described to them, the same in the app and on the website.
import {
  ALL_STUFF,
  CUSTOMER_STATUS_LABELS,
  customerGroup,
  dayName,
  formatCents,
  mainPhoto,
  SIZE_LABELS,
  TAG_LABELS,
  THING_TAGS,
  tagText,
  worthOf,
  type CustomerGroup,
  type PickupThing,
  type SizeCategory,
  type StuffCounts,
  type StuffFacts,
  type StuffFilters,
  type StuffNeed,
  type StuffPlace,
  type ThingTag,
} from '@storage/core';
import type { MyItem } from './customer';
import { categoryName, type Category } from './categories';
import { homeDay, homeSaleToSend } from './home-sales';
import type { Openings } from './openings';
import { postedOn, soldText } from './own-sales';

/** Name shown for an item; staff may not have named it yet. */
export const itemName = (item: Pick<MyItem, 'title'>) => item.title?.trim() || 'Unnamed item';

/** Where the small copy of a photo is, or the photo itself until there is one. */
export const smallest = (photo: Pick<MyItem['photos'][number], 'thumb_path' | 'storage_path'>) =>
  photo.thumb_path ?? photo.storage_path;

/** The picture for a thing in a list. */
export function listPhoto(item: MyItem): string | undefined {
  const photo = mainPhoto(item.photos);
  return photo && smallest(photo);
}

/** Its photos in the order to swipe through them: the one that stands for it, then the oldest first. */
export function galleryPhotos(item: Pick<MyItem, 'photos'>): MyItem['photos'] {
  const main = mainPhoto(item.photos);
  return main ? [main, ...item.photos.filter((p) => p.id !== main.id)] : [];
}

/** What the button on a photo in a list is called. */
export const photosLabel = (name: string, count: number) =>
  count > 1 ? `Look at ${count} photos of ${name}` : `Look at the photo of ${name}`;

/**
 * What a pickup can come for: things we did not get to yet, such as from a cancelled pickup, and
 * those at home that they put on the list. The one longest on the list is first.
 */
export function thingsToCollect(
  items: readonly Pick<
    MyItem,
    'id' | 'title' | 'status' | 'size_category' | 'to_storage_at' | 'home_location_id'
  >[],
): PickupThing[] {
  const thing = (i: (typeof items)[number]): PickupThing => ({
    id: i.id,
    title: itemName(i),
    size: i.size_category ?? undefined,
    fromHome: i.to_storage_at !== null || i.home_location_id !== null,
  });
  return [
    ...items.filter((i) => i.status === 'expected' && i.title),
    ...items
      .filter((i) => i.to_storage_at !== null)
      .sort((a, b) => (a.to_storage_at ?? '').localeCompare(b.to_storage_at ?? '')),
  ].map(thing);
}

/** What we have, or sold, cannot be deleted: only what is at home, or was not picked up yet. */
export const canDelete = (item: Pick<MyItem, 'in_own_place' | 'status'>) =>
  item.status === 'expected' || (item.in_own_place && item.status === 'stored');

/** To another place at home, or to our storage. What waits for a pickup is on its way already. */
export const canMove = (item: Pick<MyItem, 'in_own_place' | 'status'>) =>
  item.in_own_place && item.status === 'stored';

/** What to do with it can be noted until it is gone. */
export const canTag = (item: Pick<MyItem, 'status'>) =>
  !['sold', 'handed_over', 'returned'].includes(item.status);

/** So that nobody thinks "Sell" or "Garbage" does it. */
export const TAGS_HINT =
  'A note for yourself, to find these again with the filters. It does not sell, move or throw out anything.';

/** The tags that all of them have, and how many have each, for tagging several at once. */
export function tagsOf(items: readonly Pick<MyItem, 'tags'>[]) {
  const count = (tag: ThingTag) => items.filter((i) => i.tags.includes(tag)).length;
  return THING_TAGS.map((tag) => ({ tag, count: count(tag), all: count(tag) === items.length }));
}

/** Asked before things are deleted. */
export function askToDelete(items: readonly Pick<MyItem, 'title' | 'status'>[]) {
  const [first] = items;
  const one = items.length === 1;
  const lines = [`${one ? 'Its' : 'Their'} details and photos go too. This cannot be undone.`];
  if (items.some((i) => i.status === 'expected'))
    lines.push(
      `If a pickup is booked for ${one ? 'it' : 'them'}, ${one ? 'it comes' : 'they come'} off that. With nothing left to pick up, the pickup is cancelled.`,
    );
  return {
    question: one && first ? `Delete ${itemName(first)}?` : `Delete ${items.length} things?`,
    detail: lines.join(' '),
    yes: one ? 'Yes, delete it' : `Yes, delete ${items.length} things`,
  };
}

export function placeName(item: {
  location: { name: string; kind: string } | null;
  in_own_place?: boolean;
}): string | null {
  if (!item.location) return null;
  // They named it themselves: "Bin 3", "Garage".
  if (item.in_own_place) return item.location.name;
  const kind = { bin: 'Bin', shelf: 'Locker', spot: 'Oversized spot' }[item.location.kind];
  return kind ? `${kind} ${item.location.name}` : item.location.name;
}

/** The delivery that brings its bin to their door, while it is booked. */
export const deliveryOf = (item: Pick<MyItem, 'deliveries'>) =>
  item.deliveries?.find((d) => d.delivery?.status === 'booked')?.delivery ?? undefined;

/** Its group, the words for how it is, and a short line under the name. */
export function describeItem(item: MyItem): { group: CustomerGroup; label: string; meta: string } {
  let meta: string;
  const delivery = deliveryOf(item);
  switch (item.status) {
    case 'for_sale':
      meta = [
        item.list_price != null && formatCents(item.list_price),
        item.listed_at ? 'for sale' : 'we are checking it',
      ]
        .filter(Boolean)
        .join(' · ');
      break;
    case 'sold':
    case 'handed_over':
      meta = item.own_sale
        ? soldText(item.own_sale)
        : item.list_price != null
          ? `Sold for ${formatCents(item.list_price)}`
          : 'Sold';
      break;
    case 'return_requested':
      meta = delivery ? `Delivery ${dayName(delivery.delivery_date)}` : 'We are getting it ready';
      break;
    case 'ready':
      meta = delivery ? 'In the van' : 'Ready to collect';
      break;
    default:
      meta = placeName(item) ?? CUSTOMER_STATUS_LABELS[item.status];
  }
  const toSend = homeSaleToSend(item);
  if (toSend) meta = `Sold in the shop. Send it by ${homeDay(toSend.ship_by)}`;
  else if (item.home_listing && !item.home_listing.blocked_reason)
    meta += ` · in the shop for ${formatCents(item.home_listing.price_cents)}`;
  // Also a sold one: it still has to come off the other sites.
  if (item.posts.length > 0)
    meta += item.own_sale ? ` · still on ${postedOn(item)}` : ` · on ${postedOn(item)}`;
  const label =
    item.in_own_place && !item.own_sale
      ? 'At your place'
      : delivery
        ? CUSTOMER_STATUS_LABELS.return_requested
        : CUSTOMER_STATUS_LABELS[item.status];
  return { group: customerGroup(item.status), label, meta };
}

/** What filters and sorting look at. */
export const factsOf = (item: MyItem): StuffFacts => ({
  id: item.id,
  name: item.title,
  status: item.status,
  category: item.category,
  kind: item.kind,
  size: item.size_category,
  place: item.location,
  own: item.in_own_place,
  hasPhoto: item.photos.length > 0,
  tags: item.tags,
  // Our shop counts too: "posted" is everything they have for sale.
  posts: item.posts.length + (item.home_listing && !item.home_listing.blocked_reason ? 1 : 0),
  since: item.created_at,
  worth: worthOf(item),
});

/** What a thing can be found by. */
export const wordsOf = (item: MyItem, categories: Category[]): (string | null | undefined)[] => [
  itemName(item),
  item.brand,
  item.model,
  item.description,
  categoryName(categories, item.category, item.kind),
  placeName(item),
  describeItem(item).label,
  tagText(item.tags),
  postedOn(item),
];

/** "14 things in 4 bins and 3 oversized spots, 2 in a locker" */
export function stuffSummary(all: StuffFacts[]): string {
  const things = all.filter((t) => !t.own);
  // Not what they sold: it is on the list, but not at home.
  const own = all.filter((t) => t.own && t.status !== 'handed_over').length;
  const places = (kind: string) =>
    new Set(things.filter((t) => t.place?.kind === kind).map((t) => t.place?.name)).size;
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const [bins, spots] = [places('bin'), places('spot')];
  const where = [bins && count(bins, 'bin'), spots && count(spots, 'oversized spot')].filter(
    Boolean,
  );
  // Not the ones on the collection shelf: those are on their way out.
  const shelved = things.filter(
    (t) => t.place?.kind === 'shelf' && t.status !== 'ready' && t.status !== 'sold',
  ).length;
  if (things.length === 0) return `${count(own, 'thing')} in My places`;
  return `${own > 0 ? `${count(own, 'thing')} in My places, and with us ` : ''}${count(things.length, 'thing')}${where.length ? ` in ${where.join(' and ')}` : ''}${shelved ? `, ${shelved} in a locker` : ''}`;
}

export const STUFF_GROUPS: { key: 'all' | CustomerGroup; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'stored', label: 'Stored' },
  { key: 'for_sale', label: 'For sale' },
  { key: 'coming_home', label: 'Coming home' },
  { key: 'sold', label: 'Sold' },
  { key: 'other', label: 'On its way to us' },
];

/**
 * The groups to choose from, with how many each has. What is at home counts as stored, so that group
 * says nothing until they can store with us. None when there is nothing to choose.
 */
export function groupsToShow(
  counts: StuffCounts,
  group: 'all' | CustomerGroup,
  open: Openings,
): { key: 'all' | CustomerGroup; label: string; n: number }[] {
  const shown = STUFF_GROUPS.map((g) => ({
    ...g,
    n: (g.key === 'all' ? counts.all : counts.group[g.key]) ?? 0,
  })).filter(({ key, n }) => {
    if (key === 'all' || key === group) return true;
    if (key === 'stored') return open.storage;
    if (n > 0) return true;
    // Most of the time nothing is on its way.
    if (key === 'other') return false;
    return key === 'coming_home' ? open.storage : open.selling;
  });
  return shown.length > 1 ? shown : [];
}

/** A part of the filters besides the group, which has its own row of buttons. */
export type StuffPart = Exclude<keyof StuffFilters, 'group'>;
export type StuffChoice = { key: string; label: string };

const NEEDS: { key: StuffNeed; label: string }[] = [
  { key: 'details', label: 'Details missing' },
  { key: 'long_stored', label: 'Stored over 6 months' },
  { key: 'posted', label: 'Posted for sale by you' },
  { key: 'still_posted', label: 'Sold, still posted' },
];
const PLACES: { key: StuffPlace; label: string }[] = [
  { key: 'bin', label: 'In a bin' },
  { key: 'shelf', label: 'In a locker' },
  { key: 'spot', label: 'In an oversized spot' },
  { key: 'own', label: 'In My places' },
  { key: 'not_here', label: 'Not here yet' },
];
const TAGS = THING_TAGS.map((key) => ({ key, label: TAG_LABELS[key] }));
const SIZES = (Object.keys(SIZE_LABELS) as SizeCategory[]).map((key) => ({
  key,
  label: SIZE_LABELS[key],
}));

export const stuffChoices = (
  categories: Category[],
  /** The kinds of a category only show while that one is on. */
  { kinds }: Pick<StuffFilters, 'kinds'> = ALL_STUFF,
  /** Whose things there are, when they are not all of one. */
  owners: StuffChoice[] = [],
): { part: StuffPart; title: string; choices: StuffChoice[] }[] => [
  { part: 'owners', title: 'Whose it is', choices: owners },
  { part: 'tags', title: 'Tags', choices: TAGS },
  { part: 'needs', title: 'Worth a look', choices: NEEDS },
  {
    part: 'kinds',
    title: 'Category',
    choices: [
      ...categories.map((c) => ({ key: c.slug, label: c.name })),
      { key: '', label: 'No category yet' },
    ],
  },
  {
    part: 'types',
    title: 'Kind',
    choices: categories
      .filter((c) => kinds.includes(c.slug))
      .flatMap((c) => c.kinds.map((k) => ({ key: k.slug, label: k.name }))),
  },
  { part: 'places', title: 'Where it is', choices: PLACES },
  { part: 'sizes', title: 'Size', choices: SIZES },
];

/** Puts a choice on, or takes it off. */
export function toggleStuff(
  f: StuffFilters,
  part: StuffPart,
  key: string,
  categories: Pick<Category, 'slug' | 'kinds'>[],
): StuffFilters {
  const on: string[] = f[part];
  const next = on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
  if (part !== 'kinds') return { ...f, [part]: next };
  // Kinds go with their category: none may be on that is no longer shown.
  const shown = categories.filter((c) => next.includes(c.slug)).flatMap((c) => c.kinds);
  return { ...f, kinds: next, types: f.types.filter((t) => shown.some((k) => k.slug === t)) };
}

/** Things under a heading. Without a title they follow straight on from the one above. */
export type StuffShelf<T> = {
  key: string;
  /** The category, on its first shelf. */
  category?: string;
  /** How many things the whole category has. */
  count: number;
  kind?: string;
  things: T[];
};
/** With fewer things than this, headings for the kinds take more room than they are worth. */
const KINDS_FROM = 6;

/** Things sorted by category, under a heading for each category and kind, in the order given. */
export function shelveStuff<T extends Pick<StuffFacts, 'category' | 'kind'>>(
  things: T[],
  categories: Category[],
): StuffShelf<T>[] {
  const known = new Set(categories.map((c) => c.slug));
  const loose = things.filter((t) => !t.category || !known.has(t.category));
  const shelves = categories.flatMap((c): StuffShelf<T>[] => {
    const all = things.filter((t) => t.category === c.slug);
    if (all.length === 0) return [];
    const parts = [...c.kinds, { slug: null, name: 'Other' }].flatMap((k) => {
      const some = all.filter((t) => t.kind === k.slug);
      return some.length > 0 ? [{ slug: k.slug, name: k.name, things: some }] : [];
    });
    const split = all.length >= KINDS_FROM && parts.length > 1;
    if (!split)
      return [
        {
          key: c.slug,
          category: c.name,
          count: all.length,
          things: parts.flatMap((p) => p.things),
        },
      ];
    return parts.map((p, i) => ({
      key: `${c.slug} ${p.slug ?? ''}`,
      category: i === 0 ? c.name : undefined,
      count: all.length,
      kind: p.name,
      things: p.things,
    }));
  });
  if (loose.length > 0)
    shelves.push({
      key: '',
      // With nothing sorted yet, a heading would say nothing.
      category: shelves.length > 0 ? 'No category yet' : undefined,
      count: loose.length,
      things: loose,
    });
  return shelves;
}
