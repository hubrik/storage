// How a customer's things are described to them, the same in the app and on the website.
import {
  CUSTOMER_STATUS_LABELS,
  customerGroup,
  formatCents,
  mainPhoto,
  SIZE_LABELS,
  worthOf,
  type CustomerGroup,
  type SizeCategory,
  type StuffFacts,
  type StuffFilters,
  type StuffNeed,
  type StuffPlace,
} from '@storage/core';
import type { MyItem } from './customer';
import type { Category } from './to-list';

/** Name shown for an item; staff may not have named it yet. */
export const itemName = (item: Pick<MyItem, 'title'>) => item.title?.trim() || 'Unnamed item';

/** Where the small copy of a photo is, or the photo itself until there is one. */
export const smallest = (photo: MyItem['photos'][number]) => photo.thumb_path ?? photo.storage_path;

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

export function placeName(item: {
  location: { name: string; kind: string } | null;
  in_own_place?: boolean;
}): string | null {
  if (!item.location) return null;
  // They named it themselves: "Bin 3", "Garage".
  if (item.in_own_place) return item.location.name;
  const kind = { bin: 'Bin', shelf: 'Shelf', spot: 'Oversized spot' }[item.location.kind];
  return kind ? `${kind} ${item.location.name}` : item.location.name;
}

/** Its group, the words for how it is, and a short line under the name. */
export function describeItem(item: MyItem): { group: CustomerGroup; label: string; meta: string } {
  let meta: string;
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
      meta = item.list_price != null ? `Sold for ${formatCents(item.list_price)}` : 'Sold';
      break;
    case 'return_requested':
      meta = 'We are getting it ready';
      break;
    case 'ready':
      meta = 'Ready to collect';
      break;
    default:
      meta = placeName(item) ?? CUSTOMER_STATUS_LABELS[item.status];
  }
  const label = item.in_own_place ? 'At your place' : CUSTOMER_STATUS_LABELS[item.status];
  return { group: customerGroup(item.status), label, meta };
}

/** What filters and sorting look at. */
export const factsOf = (item: MyItem): StuffFacts => ({
  id: item.id,
  name: item.title,
  status: item.status,
  category: item.category,
  size: item.size_category,
  place: item.location,
  own: item.in_own_place,
  hasPhoto: item.photos.length > 0,
  since: item.created_at,
  worth: worthOf(item),
});

/** What a thing can be found by. */
export const wordsOf = (item: MyItem, categories: Category[]): (string | null | undefined)[] => [
  itemName(item),
  item.brand,
  item.model,
  item.description,
  categories.find((c) => c.slug === item.category)?.name,
  placeName(item),
  describeItem(item).label,
];

/** "14 things in 4 bins and 3 oversized spots, 2 on a shelf" */
export function stuffSummary(all: StuffFacts[]): string {
  const things = all.filter((t) => !t.own);
  const own = all.length - things.length;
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
  if (things.length === 0) return `${count(own, 'thing')} in your own places`;
  return `${own > 0 ? `${count(own, 'thing')} in your own places, and with us ` : ''}${count(things.length, 'thing')}${where.length ? ` in ${where.join(' and ')}` : ''}${shelved ? `, ${shelved} on a shelf` : ''}`;
}

export const STUFF_GROUPS: { key: 'all' | CustomerGroup; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'stored', label: 'Stored' },
  { key: 'for_sale', label: 'For sale' },
  { key: 'coming_home', label: 'Coming home' },
  { key: 'sold', label: 'Sold' },
  { key: 'other', label: 'On its way to us' },
];

/** A part of the filters besides the group, which has its own row of buttons. */
export type StuffPart = Exclude<keyof StuffFilters, 'group'>;
export type StuffChoice = { key: string; label: string };

const NEEDS: { key: StuffNeed; label: string }[] = [
  { key: 'details', label: 'Details missing' },
  { key: 'long_stored', label: 'Stored over 6 months' },
];
const PLACES: { key: StuffPlace; label: string }[] = [
  { key: 'bin', label: 'In a bin' },
  { key: 'shelf', label: 'On a shelf' },
  { key: 'spot', label: 'In an oversized spot' },
  { key: 'own', label: 'In your own places' },
  { key: 'not_here', label: 'Not here yet' },
];
const SIZES = (Object.keys(SIZE_LABELS) as SizeCategory[]).map((key) => ({
  key,
  label: SIZE_LABELS[key],
}));

export const stuffChoices = (
  categories: Category[],
): { part: StuffPart; title: string; choices: StuffChoice[] }[] => [
  { part: 'needs', title: 'Worth a look', choices: NEEDS },
  {
    part: 'kinds',
    title: 'Category',
    choices: [
      ...categories.map((c) => ({ key: c.slug, label: c.name })),
      { key: '', label: 'No category yet' },
    ],
  },
  { part: 'places', title: 'Where it is', choices: PLACES },
  { part: 'sizes', title: 'Size', choices: SIZES },
];

/** Puts a choice on, or takes it off. */
export function toggleStuff(f: StuffFilters, part: StuffPart, key: string): StuffFilters {
  const on: string[] = f[part];
  const next = on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
  return { ...f, [part]: next };
}
