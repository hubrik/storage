import type { SizeCategory } from './intake-session';
import { customerGroup, type CustomerGroup, type ItemStatus } from './status';

/**
 * Finding things among your own. It runs on the phone, over what is already loaded, so results show
 * with every letter. The shop's search is in the database (`search_shop`) and works the same way:
 * every word has to match, as it is, then as a part, then as a misspelling.
 */

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------
/** Words with the same `means` find each other. From the database. */
export type SameWord = { word: string; means: string };

const plain = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').toLowerCase();
const spaced = (s: string) =>
  plain(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const joined = (s: string) => plain(s).replace(/[^a-z0-9]+/g, '');

/** Without the ending of a plural: boxes, box; batteries, batter(y); glass stays. */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3);
  if (word.length > 4 && /(x|ch|sh|ss|z)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

const SMALL_WORDS = new Set(['a', 'an', 'and', 'the', 'my', 'of', 'for', 'in', 'with']);

/** What a thing can be found by, ready to be searched. */
export type Searchable = { text: string; words: string[] };

export function searchable(parts: (string | null | undefined)[]): Searchable {
  const all = parts.filter((p): p is string => !!p);
  // "B-14" is found as "b 14" and as "b14".
  const codes = all.flatMap((p) =>
    p.split(/\s+/).filter((w) => /[a-z0-9][^a-z0-9]+[a-z0-9]/i.test(w)),
  );
  const text = [...all.map(spaced), ...codes.map(joined)].filter(Boolean).join(' ');
  return { text: ` ${text} `, words: [...new Set(text.split(' '))] };
}

type Term = { typed: string; code?: string; same: string[] };

function terms(query: string, sameWords: SameWord[]): Term[] {
  let rest = ` ${plain(query).replace(/\s+/g, ' ').trim()} `;
  const found: Term[] = [];
  // Two words that are one thing, such as "bedside table", first.
  for (const s of sameWords) {
    if (s.word.includes(' ') && rest.includes(` ${s.word} `)) {
      rest = rest.replace(` ${s.word} `, ' ');
      found.push({ typed: s.word, same: othersLike(s.means, sameWords) });
    }
  }
  const words = rest
    .split(' ')
    .map((w) => ({ typed: spaced(w), code: joined(w) }))
    .filter((w) => w.typed);
  const telling = words.filter((w) => !SMALL_WORDS.has(w.typed));
  for (const w of telling.length > 0 || found.length > 0 ? telling : words) {
    const means = sameWords.find((s) => stem(s.word) === stem(w.typed))?.means;
    found.push({
      typed: w.typed,
      code: w.typed.includes(' ') ? w.code : undefined,
      same: means ? othersLike(means, sameWords) : [],
    });
  }
  return found.slice(0, 8);
}
const othersLike = (means: string, all: SameWord[]) =>
  all.filter((s) => s.means === means).map((s) => s.word);

/** The start of a word, or a word that means the same. */
function isIn(term: Term, thing: Searchable): boolean {
  if (
    term.code ? thing.text.includes(` ${term.code}`) : thing.text.includes(` ${stem(term.typed)}`)
  )
    return true;
  return term.same.some((w) => [w, `${w}s`, `${w}es`].some((x) => thing.text.includes(` ${x} `)));
}

/** The middle of a word, or each half of "4-person". */
function isPartOf(term: Term, thing: Searchable): boolean {
  if (term.code) return term.typed.split(' ').every((w) => thing.text.includes(` ${w}`));
  return term.typed.length >= 3 && thing.text.includes(term.typed);
}

/** Letters to change, add, take out or swap to get from one word to the other; stops past `most`. */
function lettersApart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  // Never read outside the table, but the types cannot know that.
  const at = (row: number[], i: number) => row[i] ?? Infinity;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const changed = at(last, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1);
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      row.push(
        Math.min(
          at(last, j) + 1,
          at(row, j - 1) + 1,
          changed,
          swapped ? at(before, j - 2) + 1 : Infinity,
        ),
      );
    }
    if (Math.min(...row) > most) return most + 1;
    before = last;
    last = row;
  }
  return at(last, b.length);
}

function isNearly(term: Term, thing: Searchable): boolean {
  const word = stem(term.typed);
  if (term.code || word.length < 4 || /\d/.test(word)) return false;
  const most = word.length >= 8 ? 2 : 1;
  return thing.words.some((w) => w.length >= 4 && lettersApart(word, stem(w), most) <= most);
}

/**
 * The things that have every word typed, in the order given. `close` when a word was only found by
 * guessing at its spelling.
 */
export function findThings<T extends { find: Searchable }>(
  query: string,
  things: T[],
  sameWords: SameWord[] = [],
): { found: T[]; close: boolean } {
  let found = things;
  let close = false;
  for (const term of terms(query, sameWords)) {
    // How a word is read depends on everything they own, not on the other words typed.
    const read = [isIn, isPartOf, isNearly].find((how) => things.some((t) => how(term, t.find)));
    if (!read) return { found: [], close: false };
    if (read === isNearly) close = true;
    found = found.filter((t) => read(term, t.find));
  }
  return { found, close: close && found.length > 0 };
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------
export type StuffPlace = 'bin' | 'shelf' | 'spot' | 'own' | 'not_here';
export type StuffNeed = 'details' | 'long_stored' | 'posted' | 'still_posted';

/** What its owner means to do with a thing. Only a note: nothing is sold, moved or thrown out by it. */
export const THING_TAGS = ['sell', 'repair', 'donate', 'store', 'recycle', 'garbage'] as const;
export type ThingTag = (typeof THING_TAGS)[number];
export const TAG_LABELS: Record<ThingTag, string> = {
  sell: 'Sell',
  repair: 'Repair',
  donate: 'Donate',
  store: 'Store',
  recycle: 'Recycle',
  garbage: 'Garbage',
};
/** "Sell, Repair" */
export const tagText = (tags: readonly ThingTag[]) => tags.map((t) => TAG_LABELS[t]).join(', ');

export type StuffFilters = {
  group: 'all' | CustomerGroup;
  /** Category slugs; '' is "no category yet". */
  kinds: string[];
  /** Slugs of the kinds within those categories, such as Climbing. */
  types: string[];
  places: StuffPlace[];
  sizes: SizeCategory[];
  needs: StuffNeed[];
  tags: ThingTag[];
  /** Whose things, as in `owner` of a thing. */
  owners: string[];
};
export const ALL_STUFF: StuffFilters = {
  group: 'all',
  kinds: [],
  types: [],
  places: [],
  sizes: [],
  needs: [],
  tags: [],
  owners: [],
};

/** What filters and sorting look at. */
export type StuffFacts = {
  id: string;
  name: string | null;
  status: ItemStatus;
  category: string | null;
  /** What sort of thing it is within its category. */
  kind: string | null;
  size: SizeCategory | null;
  place: { name: string; kind: string } | null;
  /** In a place of their own, not with us. */
  own?: boolean;
  /** Whose it is, in a list with things of more than one. */
  owner?: string;
  hasPhoto: boolean;
  /** Left out where they are not the reader's to see, such as in the back office. */
  tags?: ThingTag[];
  /** On how many other sites its owner posted it. Left out like the tags. */
  posts?: number;
  /** Its owner's own price, or else what we estimate, in cents. Null until there is one. */
  worth: number | null;
  /** When it was added, as an ISO time. */
  since: string;
};

const LONG_STORED_MONTHS = 6;
/** Photos, letters and documents: we never nudge anyone to part with those. */
const KEEPSAKES = 'papers';

export function needsOf(t: StuffFacts, now: Date): StuffNeed[] {
  const needs: StuffNeed[] = [];
  const open = !['sold', 'handed_over', 'returned'].includes(t.status);
  if (open && (!t.name?.trim() || !t.category || !t.hasPhoto)) needs.push('details');
  const then = new Date(now);
  then.setMonth(then.getMonth() - LONG_STORED_MONTHS);
  if (t.status === 'stored' && t.category !== KEEPSAKES && Date.parse(t.since) <= then.getTime())
    needs.push('long_stored');
  if (t.posts) needs.push(open ? 'posted' : 'still_posted');
  return needs;
}

const placeOf = (t: StuffFacts): StuffPlace | null => {
  if (t.status === 'expected' || t.status === 'in_transit') return 'not_here';
  if (t.own) return t.status === 'handed_over' ? null : 'own';
  const kind = t.place?.kind;
  return kind === 'bin' || kind === 'shelf' || kind === 'spot' ? kind : null;
};

/** One part of the filters: which of its choices a thing fits, and which are on. */
type Part = Exclude<keyof StuffFilters, 'group'>;
const PARTS: Part[] = ['kinds', 'types', 'places', 'sizes', 'needs', 'tags', 'owners'];
function fitsOf(t: StuffFacts, part: Part, now: Date): string[] {
  if (part === 'kinds') return [t.category ?? ''];
  if (part === 'needs') return needsOf(t, now);
  if (part === 'tags') return t.tags ?? [];
  if (part === 'owners') return t.owner ? [t.owner] : [];
  const one = part === 'types' ? t.kind : part === 'places' ? placeOf(t) : t.size;
  return one ? [one] : [];
}

/** Any of the choices within a part, and every part. `except` leaves one out, for counting. */
function fits(t: StuffFacts, f: StuffFilters, now: Date, except?: keyof StuffFilters): boolean {
  if (except !== 'group' && f.group !== 'all' && customerGroup(t.status) !== f.group) return false;
  return PARTS.every((part) => {
    const on: readonly string[] = f[part];
    return part === except || on.length === 0 || fitsOf(t, part, now).some((k) => on.includes(k));
  });
}

export const filterStuff = <T extends StuffFacts>(things: T[], f: StuffFilters, now = new Date()) =>
  things.filter((t) => fits(t, f, now));

export type StuffCounts = Record<keyof StuffFilters, Record<string, number>> & { all: number };

/** How many things each choice has, with the other parts of the filters as they are. */
export function countStuff(things: StuffFacts[], f: StuffFilters, now = new Date()): StuffCounts {
  const counts: StuffCounts = {
    all: 0,
    group: {},
    kinds: {},
    types: {},
    places: {},
    sizes: {},
    needs: {},
    tags: {},
    owners: {},
  };
  const add = (part: keyof StuffFilters, key: string) =>
    (counts[part][key] = (counts[part][key] ?? 0) + 1);
  for (const t of things) {
    if (fits(t, f, now, 'group')) {
      counts.all++;
      add('group', customerGroup(t.status));
    }
    for (const part of PARTS)
      if (fits(t, f, now, part)) fitsOf(t, part, now).forEach((key) => add(part, key));
  }
  return counts;
}

/** How many filters are on besides the group, which has its own row of buttons. */
export const stuffFilterCount = (f: StuffFilters) =>
  PARTS.reduce((n, part) => n + f[part].length, 0);

// ---------------------------------------------------------------------------
// Worth
// ---------------------------------------------------------------------------
/** What a thing counts for: the price its owner set, or else the estimate. */
export const worthOf = (t: { list_price: number | null; estimated_value: number | null }) =>
  t.list_price ?? t.estimated_value;

/** Not sold, and not gone in another way. */
export const stillTheirs = ({ status }: Pick<StuffFacts, 'status'>) =>
  !['sold', 'handed_over', 'returned'].includes(status);

export type Total = {
  cents: number;
  /** How many have a price, and how many still wait for one. */
  priced: number;
  waiting: number;
};

/** Prices added up. One that is not known yet is null. */
export function addUp(prices: readonly (number | null)[]): Total {
  const known = prices.filter((p) => p !== null);
  return {
    cents: known.reduce((sum, p) => sum + p, 0),
    priced: known.length,
    waiting: prices.length - known.length,
  };
}

/** Everything still theirs added up, and how many of those have no price yet. */
export const totalWorth = (things: Pick<StuffFacts, 'status' | 'worth'>[]): Total =>
  addUp(things.filter(stillTheirs).map((t) => t.worth ?? null));

// ---------------------------------------------------------------------------
// Order
// ---------------------------------------------------------------------------
export const STUFF_SORTS = [
  { key: 'category', label: 'By category' },
  { key: 'newest', label: 'Newest first' },
  { key: 'oldest', label: 'Longest stored' },
  { key: 'name', label: 'Name, A to Z' },
  { key: 'place', label: 'Where it is' },
  { key: 'size', label: 'Largest first' },
  { key: 'worth', label: 'Worth the most' },
] as const;
export type StuffSort = (typeof STUFF_SORTS)[number]['key'];

const SIZE_ORDER: (SizeCategory | null)[] = ['oversized', 'large', 'medium', 'small', null];
const byText = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** Things without one go last. */
const text = (a: string | null | undefined, b: string | null | undefined) =>
  a && b ? byText.compare(a, b) : Number(!a) - Number(!b);

export function sortStuff<T extends StuffFacts>(things: T[], sort: StuffSort): T[] {
  const newest = (a: T, b: T) => b.since.localeCompare(a.since) || a.id.localeCompare(b.id);
  const order: Record<StuffSort, (a: T, b: T) => number> = {
    category: (a, b) =>
      text(a.category, b.category) || text(a.kind, b.kind) || text(a.name?.trim(), b.name?.trim()),
    newest,
    oldest: (a, b) => -newest(a, b),
    name: (a, b) => text(a.name?.trim(), b.name?.trim()),
    place: (a, b) => text(a.place?.name, b.place?.name) || text(a.name?.trim(), b.name?.trim()),
    size: (a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size),
    worth: (a, b) => (b.worth ?? -1) - (a.worth ?? -1),
  };
  return [...things].sort((a, b) => order[sort](a, b) || newest(a, b));
}

// ---------------------------------------------------------------------------
// Photo
// ---------------------------------------------------------------------------
const PHOTO_ORDER = ['listing', 'intake', 'customer_pre', 'door_verification'];

/**
 * The photo that stands for a thing in its owner's list: the one they picked, or else the clearest.
 * One taken at the door is the last choice, because it is often of the whole pile.
 */
export function mainPhoto<P extends { kind: string; is_main: boolean; created_at: string }>(
  photos: P[],
): P | undefined {
  const rank = (p: P) => (p.is_main ? -1 : PHOTO_ORDER.indexOf(p.kind));
  return [...photos].sort(
    (a, b) => rank(a) - rank(b) || a.created_at.localeCompare(b.created_at),
  )[0];
}
