import { itemStatusSchema, type ContainerKind, type ItemStatus } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';
import type { Database, Tables } from './database.types';

export type InventoryRow = Database['public']['Views']['inventory']['Row'];
export type Location = Tables<'locations'>;
export type ScanEvent = Tables<'scan_events'>;
export type LabelTarget = Database['public']['Enums']['label_target'];
export type SizeCategory = Database['public']['Enums']['size_category'];

export const inventoryQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: itemStatusSchema.optional(),
  ownerId: z.string().uuid().optional(),
  category: z.string().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type InventoryQuery = z.input<typeof inventoryQuerySchema>;

/** Search the inventory. Matches title, description, owner, location and label codes. */
export async function listInventory(db: StorageClient, query: InventoryQuery = {}) {
  const { q, status, ownerId, category, page, pageSize } = inventoryQuerySchema.parse(query);
  let req = db
    .from('inventory')
    .select('*', { count: 'exact' })
    .order('updated_at', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (q) {
    for (const word of q.toLowerCase().split(/\s+/).filter(Boolean)) {
      req = req.like('search_text', `%${word.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
    }
  }
  if (status) req = req.eq('status', status);
  if (category) req = req.eq('category', category);
  if (ownerId) req = req.eq('owner_id', ownerId);
  const { data, error, count } = await req;
  if (error) throw error;
  return { rows: data, total: count ?? 0, page, pageSize };
}

export type ScanEventWithNames = ScanEvent & {
  actor: { full_name: string | null } | null;
  from_location: { name: string } | null;
  to_location: { name: string } | null;
  label: { code: string } | null;
};

/** One item with its photos and full scan history, newest first. */
export async function getItem(db: StorageClient, id: string) {
  const [item, photos, history] = await Promise.all([
    db.from('inventory').select('*').eq('id', id).maybeSingle(),
    db.from('item_photos').select('*').eq('item_id', id).order('created_at'),
    db
      .from('scan_events')
      .select(
        '*, actor:profiles!scan_events_actor_id_fkey(full_name), from_location:locations!scan_events_from_location_id_fkey(name), to_location:locations!scan_events_to_location_id_fkey(name), label:labels(code)',
      )
      .eq('item_id', id)
      .order('occurred_at', { ascending: false }),
  ]);
  if (item.error) throw item.error;
  if (photos.error) throw photos.error;
  if (history.error) throw history.error;
  if (!item.data) return null;
  return {
    item: item.data,
    photos: photos.data,
    history: history.data as unknown as ScanEventWithNames[],
  };
}

export async function updateItemDetails(
  db: StorageClient,
  id: string,
  patch: {
    title?: string | null;
    description?: string | null;
    size_category?: SizeCategory | null;
  },
) {
  const { error } = await db.from('items').update(patch).eq('id', id);
  if (error) throw error;
}

/** Say which floor of its site a locker or floor spot is on. The site's own id: on none. */
export async function setFloor(db: StorageClient, locationId: string, floorId: string) {
  const { error } = await db.rpc('set_floor', { p_location_id: locationId, p_floor_id: floorId });
  if (error) throw error;
}

/** The whole location tree, flat; build the tree with `buildLocationTree`. */
export async function listLocations(db: StorageClient) {
  const { data, error } = await db.from('locations').select('*').order('name');
  if (error) throw error;
  return data;
}

export type LocationNode = Location & { children: LocationNode[] };

export function buildLocationTree(rows: Location[]): LocationNode[] {
  const byId = new Map<string, LocationNode>();
  for (const row of rows) byId.set(row.id, { ...row, children: [] });
  const roots: LocationNode[] = [];
  for (const node of byId.values()) {
    const parent = node.parent_id ? byId.get(node.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (nodes: LocationNode[]) => {
    // Floors as in the building, the top one first.
    nodes.sort(
      (a, b) =>
        (b.floor_number ?? -Infinity) - (a.floor_number ?? -Infinity) ||
        a.name.localeCompare(b.name, 'en', { numeric: true }),
    );
    for (const n of nodes) sort(n.children);
  };
  sort(roots);
  return roots;
}

// ---------------------------------------------------------------------------
// Labels and scan RPCs
// ---------------------------------------------------------------------------

export async function createLabelBatch(db: StorageClient, count: number) {
  const { data, error } = await db.rpc('create_label_batch', { p_count: count });
  if (error) throw error;
  return data;
}

export async function listLabelBatches(db: StorageClient) {
  const { data, error } = await db
    .from('label_batches')
    .select('*, creator:profiles(full_name)')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data;
}

export async function listLabels(
  db: StorageClient,
  filter: { batchId?: string; codes?: string[] },
) {
  let req = db.from('labels').select('*').order('created_at').order('code');
  if (filter.batchId) req = req.eq('batch_id', filter.batchId);
  if (filter.codes) req = req.in('code', filter.codes);
  const { data, error } = await req;
  if (error) throw error;
  return data;
}

export async function bindLabel(
  db: StorageClient,
  code: string,
  targetType: LabelTarget,
  targetId: string,
) {
  const { data, error } = await db.rpc('bind_label', {
    p_code: code,
    p_target_type: targetType,
    p_target_id: targetId,
  });
  if (error) throw error;
  return data;
}

export type LabelPlace = {
  id: string;
  kind: 'bin' | 'shelf' | 'spot';
  name: string;
  /** Where it is, e.g. "Lockers A, A1 front pick". */
  within: string;
  /** Its current label, if it has one. */
  code: string | null;
};

/** Every bin, shelf and spot with its label; the ones without a label come first. */
export function labelPlaces(
  locations: Pick<Location, 'id' | 'parent_id' | 'kind' | 'name'>[],
  labels: { code: string; target_id: string | null }[],
): LabelPlace[] {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const codeOf = new Map(labels.map((l) => [l.target_id, l.code]));
  const within = (parentId: string | null): string => {
    const names: string[] = [];
    let parent = parentId ? byId.get(parentId) : undefined;
    while (parent && parent.kind !== 'region') {
      names.unshift(parent.name);
      parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
    }
    return names.join(', ');
  };
  const places: LabelPlace[] = [];
  for (const l of locations) {
    if (l.kind !== 'bin' && l.kind !== 'shelf' && l.kind !== 'spot') continue;
    places.push({
      id: l.id,
      kind: l.kind,
      name: l.name,
      within: within(l.parent_id),
      code: codeOf.get(l.id) ?? null,
    });
  }
  return places.sort(
    (a, b) =>
      Number(a.code !== null) - Number(b.code !== null) ||
      a.name.localeCompare(b.name, 'en', { numeric: true }),
  );
}

export async function listLabelPlaces(db: StorageClient): Promise<LabelPlace[]> {
  const [locations, labels] = await Promise.all([
    listLocations(db),
    db
      .from('labels')
      .select('code, target_id')
      .in('target_type', ['bin', 'shelf', 'spot'])
      .is('retired_at', null),
  ]);
  if (labels.error) throw labels.error;
  return labelPlaces(locations, labels.data);
}

export type MoveTarget = Pick<LabelPlace, 'id' | 'name' | 'within'> & {
  kind: ContainerKind;
  /** Nobody rents it now, so putting something in it starts a rental. Never so for a shelf. */
  empty: boolean;
};

/** Where a thing may move to: shelves, and bins and spots that are empty or its owner's. */
export function moveTargets(
  places: LabelPlace[],
  rentals: { location_id: string; customer_id: string }[],
  thing: { ownerId: string; locationId: string | null; oversized: boolean },
): MoveTarget[] {
  const renter = new Map(rentals.map((r) => [r.location_id, r.customer_id]));
  return places
    .flatMap(({ id, kind, name, within }): MoveTarget[] => {
      const rentedBy = renter.get(id);
      if (id === thing.locationId) return [];
      // Customers share shelves: each pays for their own things on one.
      if (kind === 'shelf') return [{ id, kind, name, within, empty: false }];
      if (kind === 'bin' && thing.oversized) return [];
      if (rentedBy && rentedBy !== thing.ownerId) return [];
      return [{ id, kind, name, within, empty: !rentedBy }];
    })
    .sort(
      (a, b) =>
        a.within.localeCompare(b.within, 'en', { numeric: true }) ||
        a.name.localeCompare(b.name, 'en', { numeric: true }),
    );
}

export async function listMoveTargets(
  db: StorageClient,
  thing: Parameters<typeof moveTargets>[2],
): Promise<MoveTarget[]> {
  const [places, rentals] = await Promise.all([
    listLabelPlaces(db),
    db.from('rentals').select('location_id, customer_id').is('item_id', null).is('ended_at', null),
  ]);
  if (rentals.error) throw rentals.error;
  return moveTargets(places, rentals.data, thing);
}

export async function scanItemIntoBin(db: StorageClient, binCode: string, itemId: string) {
  const { data, error } = await db.rpc('scan_item_into_bin', {
    p_bin_code: binCode,
    p_item_id: itemId,
  });
  if (error) throw error;
  return data;
}

export async function moveBinToShelf(db: StorageClient, binCode: string, shelfCode: string) {
  const { data, error } = await db.rpc('move_bin_to_shelf', {
    p_bin_code: binCode,
    p_shelf_code: shelfCode,
  });
  if (error) throw error;
  return data;
}

export async function moveItem(
  db: StorageClient,
  itemId: string,
  toLocationId: string,
  newLabelCode?: string,
) {
  const { data, error } = await db.rpc('move_item', {
    p_item_id: itemId,
    p_to_location_id: toLocationId,
    p_new_label_code: newLabelCode,
  });
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
  return data;
}

const locationKindSchema = z.enum(['region', 'site', 'floor', 'locker', 'shelf', 'bin', 'spot']);

export const labelLookupSchema = z.object({
  found: z.boolean(),
  code: z.string().optional(),
  bound: z.boolean().optional(),
  retired: z.boolean().optional(),
  target_type: z.enum(['bin', 'item', 'bag', 'shelf', 'spot', 'room']).nullable().optional(),
  target_id: z.string().uuid().nullable().optional(),
  location_name: z.string().nullable().optional(),
  item_count: z.number().nullable().optional(),
  /** Things packed into this bin at a customer's door and not stored yet. */
  arriving: z.number().nullable().optional(),
  item_id: z.string().uuid().nullable().optional(),
  title: z.string().nullable().optional(),
  status: itemStatusSchema.nullable().optional(),
  owner_name: z.string().nullable().optional(),
  /** In a place of the customer's own, which only they and their team are told. */
  own_place: z.boolean().optional(),
  /** Where it is, nearest place first, up to its site. */
  path: z.array(z.object({ kind: locationKindSchema, name: z.string() })).optional(),
});
export type LabelLookup = z.infer<typeof labelLookupSchema>;

const PLACE_WORDS: Partial<Record<z.infer<typeof locationKindSchema>, string>> = {
  shelf: 'Shelf',
  bin: 'Bin',
  spot: 'Spot',
};

/** "Bin B-14, Shelf A1, Locker A, Nelson unit". Null when it has no place. */
export function placePath(path: LabelLookup['path']): string | null {
  if (!path?.length) return null;
  return path
    .map((p) => (PLACE_WORDS[p.kind] ? `${PLACE_WORDS[p.kind]} ${p.name}` : p.name))
    .join(', ');
}

export async function lookupLabel(db: StorageClient, code: string): Promise<LabelLookup> {
  const { data, error } = await db.rpc('lookup_label', { p_code: code });
  if (error) throw error;
  return labelLookupSchema.parse(data);
}

/** Pull the label code out of a scanned QR value: a bare code or a .../l/<code> URL. */
export function parseLabelCode(scanned: string): string | null {
  const code = scanned
    .trim()
    .replace(/^.*\/l\//, '')
    .toUpperCase();
  return /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/.test(code) ? code : null;
}

export type { ItemStatus };

/** Put a returned thing (stored, no place, no label) into a bin, or onto a shelf or spot with a new label. */
export async function putBackItem(
  db: StorageClient,
  itemId: string,
  containerCode: string,
  newLabelCode?: string,
) {
  const { data, error } = await db.rpc('put_back_item', {
    p_item_id: itemId,
    p_container_code: containerCode,
    ...(newLabelCode ? { p_new_label_code: newLabelCode } : {}),
  });
  if (error) throw error;
  return data;
}
