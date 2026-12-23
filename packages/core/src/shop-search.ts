import { itemConditionSchema, type ItemCondition } from './condition';
import { SIZE_LABELS, type SizeCategory } from './intake-session';
import { formatCents, parseDollars, type Cents } from './money';

/** What someone is looking for in the shop. The website keeps it in the address, so it can be shared. */
export type ShopFilters = {
  q: string;
  category?: string;
  conditions: ItemCondition[];
  sizes: SizeCategory[];
  city?: string;
  min?: Cents;
  max?: Cents;
  sort?: ShopSort;
  page: number;
};

export const SHOP_SORTS = [
  { key: 'newest', label: 'Newest' },
  { key: 'price_low', label: 'Lowest price' },
  { key: 'price_high', label: 'Highest price' },
] as const;
export type ShopSort = (typeof SHOP_SORTS)[number]['key'];

export const EVERYTHING: ShopFilters = { q: '', conditions: [], sizes: [], page: 1 };

const SIZES = Object.keys(SIZE_LABELS) as SizeCategory[];
type Params = Record<string, string | string[] | undefined>;

/** Reads an address. Anything that makes no sense is left out. */
export function readShopFilters(params: Params): ShopFilters {
  const all = (key: string) => [params[key] ?? []].flat();
  const one = (key: string) => all(key)[0]?.trim() || undefined;
  const dollars = (key: string) => {
    const cents = parseDollars(one(key) ?? '');
    // Past this the database's whole numbers run out.
    return cents != null && cents <= 100_000_000 ? cents : undefined;
  };
  let min = dollars('min');
  let max = dollars('max');
  if (min != null && max != null && min > max) [min, max] = [max, min];
  const page = Number(one('page'));
  return {
    q: (one('q') ?? '').slice(0, 100),
    category: one('category'),
    conditions: itemConditionSchema.options.filter((c) => all('condition').includes(c)),
    sizes: SIZES.filter((s) => all('size').includes(s)),
    city: one('city'),
    min,
    max,
    sort: SHOP_SORTS.find((s) => s.key === one('sort'))?.key,
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

/** The address for these filters, shortest form: "/search?q=kayak&condition=good". */
export function shopSearchPath(filters: Partial<ShopFilters>): string {
  const f = { ...EVERYTHING, ...filters };
  const parts: string[] = [];
  const put = (key: string, value: string | undefined) => {
    if (value) parts.push(`${key}=${encodeURIComponent(value)}`);
  };
  const dollars = (cents?: Cents) => (cents == null ? undefined : String(cents / 100));
  put('q', f.q);
  put('category', f.category);
  f.conditions.forEach((c) => put('condition', c));
  f.sizes.forEach((s) => put('size', s));
  put('city', f.city);
  put('min', dollars(f.min));
  put('max', dollars(f.max));
  put('sort', f.sort);
  if (f.page > 1) put('page', String(f.page));
  return parts.length ? `/search?${parts.join('&')}` : '/search';
}

/** "$50 to $200", "Up to $200", "$50 or more"; null without a price filter. */
export function priceRangeText(min?: Cents, max?: Cents): string | null {
  if (min != null && max != null) return `${formatCents(min)} to ${formatCents(max)}`;
  if (max != null) return `Up to ${formatCents(max)}`;
  return min != null ? `${formatCents(min)} or more` : null;
}

/** How many filters are on, for the "Filters" button. The words, category and order are shown elsewhere. */
export function filterCount(f: ShopFilters): number {
  return (
    f.conditions.length +
    f.sizes.length +
    (f.city ? 1 : 0) +
    (f.min != null || f.max != null ? 1 : 0)
  );
}
