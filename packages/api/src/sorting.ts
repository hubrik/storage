// Putting things in categories with AI: how it is going, what it was unsure about, and taking it back.
import { z } from 'zod';
import type { StorageClient } from './client';
import type { MyItem } from './customer';
import { ActionError } from './pickups';
import { categoryName, type Category } from './categories';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export const sortGuessesSchema = z.array(
  z.object({ category: z.string(), kind: z.string().nullable() }),
);
export type SortGuess = z.infer<typeof sortGuessesSchema>[number];

/** Choose the category and kind of a thing, or take them off. A person's choice always stands. */
export async function setItemCategory(
  db: StorageClient,
  id: string,
  category: string | null,
  kind: string | null,
) {
  const { error } = await db.rpc('set_item_category', {
    p_item_id: id,
    p_category: category ?? '',
    p_kind: kind ?? '',
  });
  if (error) fail(error);
}

const sortingSchema = z.object({
  on: z.boolean(),
  /** How many things are in line. */
  waiting: z.number().int(),
  /** The last sorting, until its owner says it is good or takes it back. */
  sort_id: z.uuid().nullable(),
  sorted_at: z.string().nullable(),
  /** It is their own list, and they have not said yet if we may use AI. */
  ask: z.boolean().default(false),
});
export type Sorting = z.infer<typeof sortingSchema>;

export async function getSorting(db: StorageClient, ownerId: string): Promise<Sorting> {
  const { data, error } = await db.rpc('my_sorting', { p_owner_id: ownerId });
  if (error) fail(error);
  return sortingSchema.parse(data);
}

/** Put everything without a category in line. Returns how many things that is. */
export async function sortMyThings(db: StorageClient, ownerId: string): Promise<number> {
  const { data, error } = await db.rpc('sort_my_things', { p_owner_id: ownerId });
  if (error) fail(error);
  return data;
}

/** Keep the last sorting, or take it back. Returns how many things lost their category. */
export async function closeSort(db: StorageClient, sortId: string, undo: boolean): Promise<number> {
  const { data, error } = await db.rpc('close_sort', { p_sort_id: sortId, p_undo: undo });
  if (error) fail(error);
  return data;
}

type Sortable = Pick<MyItem, 'status' | 'category' | 'sort_guesses' | 'sorted_in'>;

/** What there is to do or see about sorting. */
export type SortNews<T> = {
  /** The AI could not tell. */
  toCheck: T[];
  /** What it sorted last, and may still be taken back. */
  sorted: T[];
  waiting: number;
  /** Without a category and not in line, so that asking for a sorting does something. */
  unsorted: number;
};

export function sortNews<T extends Sortable>(sorting: Sorting, items: T[]): SortNews<T> {
  const open = items.filter((i) => !['sold', 'handed_over', 'returned'].includes(i.status));
  const toCheck = open.filter((i) => i.sort_guesses !== null && !i.category);
  const loose = open.filter((i) => !i.category).length;
  return {
    toCheck,
    sorted: sorting.sort_id ? open.filter((i) => i.sorted_in === sorting.sort_id) : [],
    waiting: sorting.waiting,
    unsorted: sorting.on ? Math.max(0, loose - toCheck.length - sorting.waiting) : 0,
  };
}

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;

/** The line at the top of My stuff that leads to all of it. Null when there is nothing to say. */
export function sortLine(
  news: SortNews<unknown>,
): { label: string; detail: string; toDo: boolean } | null {
  const { toCheck, sorted, waiting, unsorted } = news;
  const busy = waiting > 0 ? `Sorting ${things(waiting)} now.` : '';
  if (toCheck.length > 0)
    return {
      label: 'Check these',
      detail: [`The AI could not place ${things(toCheck.length)}.`, busy].filter(Boolean).join(' '),
      toDo: true,
    };
  if (busy) return { label: 'Sorting with AI', detail: busy, toDo: false };
  if (sorted.length > 0)
    return {
      label: 'Sorted with AI',
      detail: `${things(sorted.length)} got a category. Keep it or undo it.`,
      toDo: false,
    };
  if (unsorted > 0)
    return {
      label: 'Sort with AI',
      detail: `${things(unsorted)} without a category`,
      toDo: false,
    };
  return null;
}

/** The line for the first account with something to check, or else the first with anything to say. */
export function sortLineOf<A extends { of: { ownerId: string }; sorting?: Sorting | null }>(
  accounts: A[],
  items: (Sortable & Pick<MyItem, 'owner_id'>)[],
): (NonNullable<ReturnType<typeof sortLine>> & { account: A }) | undefined {
  const lines = accounts.flatMap((account) => {
    const theirs = items.filter((i) => i.owner_id === account.of.ownerId);
    const line = account.sorting && sortLine(sortNews(account.sorting, theirs));
    return line ? [{ ...line, account }] : [];
  });
  return lines.find((l) => l.toDo) ?? lines[0];
}

/** The guesses as buttons. One that is no longer a category is left out. */
export function guessChoices(guesses: SortGuess[] | null, categories: Category[]) {
  return (guesses ?? []).flatMap((g) => {
    const label = categoryName(categories, g.category, g.kind);
    return label ? [{ ...g, label }] : [];
  });
}

/** What staff have to look at: things with us that the AI could not place. */
const staffCheckSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  sort_guesses: sortGuessesSchema,
  owner: z.object({ full_name: z.string().nullable() }).nullable(),
  photos: z.array(
    z.object({
      storage_path: z.string(),
      thumb_path: z.string().nullable(),
      kind: z.string(),
      is_main: z.boolean(),
      created_at: z.string(),
    }),
  ),
});

export async function listToCheck(db: StorageClient) {
  const { data, error } = await db
    .from('items')
    .select(
      'id, title, sort_guesses, owner:profiles!items_owner_id_fkey(full_name), photos:item_photos(storage_path, thumb_path, kind, is_main, created_at)',
    )
    .not('sort_guesses', 'is', null)
    .not('status', 'in', '(sold,handed_over,returned)')
    .order('created_at')
    .limit(100);
  if (error) fail(error);
  return z.array(staffCheckSchema).parse(data);
}

export async function countToCheck(db: StorageClient): Promise<number> {
  const { count, error } = await db
    .from('items')
    .select('id', { count: 'exact', head: true })
    .not('sort_guesses', 'is', null)
    .not('status', 'in', '(sold,handed_over,returned)');
  if (error) fail(error);
  return count ?? 0;
}
