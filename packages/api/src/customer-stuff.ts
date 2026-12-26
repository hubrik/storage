// Everything one customer has or had with us, to look through and search in the back office.
import {
  CUSTOMER_STATUS_LABELS,
  findThings,
  itemStatusSchema,
  mainPhoto,
  searchable,
  sortStuff,
  STUFF_SORTS,
  worthOf,
  type ItemStatus,
  type SameWord,
  type Searchable,
  type StuffFacts,
} from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { HERE } from './customers';
import { everyRow } from './rows';

const placedSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  status: itemStatusSchema,
  size_category: z.enum(['small', 'medium', 'large', 'oversized']).nullable(),
  list_price: z.number().int().nullable(),
  created_at: z.string(),
  location_id: z.uuid().nullable(),
  location_name: z.string().nullable(),
  location_kind: z.string().nullable(),
  parent_location_name: z.string().nullable(),
  label_code: z.string().nullable(),
  bin_label_code: z.string().nullable(),
});

const extraSchema = z.object({
  id: z.uuid(),
  category: z.string().nullable(),
  kind: z.string().nullable(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  color: z.string().nullable(),
  estimated_value: z.number().int().nullable(),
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

export type CustomerThing = StuffFacts &
  Omit<z.infer<typeof placedSchema>, 'title' | 'status' | 'size_category' | 'created_at'> & {
    brand: string | null;
    model: string | null;
    /** Where the picture to know it by is stored. */
    photo: string | null;
    find: Searchable;
  };

/** Every thing of a customer's, also the ones that are gone. */
export async function listCustomerStuff(
  db: StorageClient,
  customerId: string,
): Promise<CustomerThing[]> {
  const [placed, extras] = await Promise.all([
    everyRow((from, to) =>
      db
        .from('inventory')
        .select(
          'id, title, description, status, size_category, list_price, created_at, location_id, location_name, location_kind, parent_location_name, label_code, bin_label_code',
        )
        .eq('owner_id', customerId)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      db
        .from('items')
        .select(
          'id, category, kind, brand, model, color, estimated_value, photos:item_photos(storage_path, thumb_path, kind, is_main, created_at)',
        )
        .eq('owner_id', customerId)
        .order('id')
        .range(from, to),
    ),
  ]);
  const extraOf = new Map(
    z
      .array(extraSchema)
      .parse(extras)
      .map((e) => [e.id, e]),
  );
  return z
    .array(placedSchema)
    .parse(placed)
    .map(({ title, status, size_category, created_at, ...row }) => {
      const extra = extraOf.get(row.id);
      const photo = mainPhoto(extra?.photos ?? []);
      return {
        ...row,
        name: title,
        status,
        size: size_category,
        since: created_at,
        category: extra?.category ?? null,
        kind: extra?.kind ?? null,
        brand: extra?.brand ?? null,
        model: extra?.model ?? null,
        place: row.location_name
          ? { name: row.location_name, kind: row.location_kind ?? '' }
          : null,
        hasPhoto: photo !== undefined,
        worth: worthOf({
          list_price: row.list_price,
          estimated_value: extra?.estimated_value ?? null,
        }),
        photo: photo ? (photo.thumb_path ?? photo.storage_path) : null,
        find: searchable([
          title,
          row.description,
          extra?.category,
          extra?.kind,
          extra?.brand,
          extra?.model,
          extra?.color,
          row.location_name,
          row.parent_location_name,
          row.label_code,
          row.bin_label_code,
          CUSTOMER_STATUS_LABELS[status],
        ]),
      };
    });
}

/** Which of a customer's things to show, by whether we have them. */
export const STUFF_SHOWS = [
  { key: 'here', label: 'With us now' },
  { key: 'coming', label: 'Not here yet' },
  { key: 'gone', label: 'Gone' },
  { key: 'all', label: 'Everything' },
] as const;
export type StuffShow = (typeof STUFF_SHOWS)[number]['key'];

const COMING: ItemStatus[] = ['expected', 'in_transit'];

export function isShown(status: ItemStatus, show: StuffShow): boolean {
  if (show === 'all') return true;
  if (show === 'here') return HERE.includes(status);
  if (show === 'coming') return COMING.includes(status);
  return !HERE.includes(status) && !COMING.includes(status);
}

/** What is in the address of the page. Anything odd in it is left out. */
export const stuffQuerySchema = z.object({
  q: z.string().trim().max(100).default('').catch(''),
  show: z
    .enum(STUFF_SHOWS.map((s) => s.key))
    .default('here')
    .catch('here'),
  sort: z
    .enum(STUFF_SORTS.map((s) => s.key))
    .default('newest')
    .catch('newest'),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});

/** One page of a customer's things, and how many of the ones found are here, coming and gone. */
export function pageOfStuff(
  things: CustomerThing[],
  query: z.output<typeof stuffQuerySchema>,
  sameWords: SameWord[] = [],
  pageSize = 50,
) {
  const { found, close } = findThings(query.q, things, sameWords);
  const shown = sortStuff(
    found.filter((t) => isShown(t.status, query.show)),
    query.sort,
  );
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const page = Math.min(query.page, pages);
  const count = (show: StuffShow) => found.filter((t) => isShown(t.status, show)).length;
  return {
    rows: shown.slice((page - 1) * pageSize, page * pageSize),
    total: shown.length,
    page,
    pages,
    /** A word was only found by guessing at its spelling. */
    close,
    counts: {
      here: count('here'),
      coming: count('coming'),
      gone: count('gone'),
      all: found.length,
    },
  };
}
