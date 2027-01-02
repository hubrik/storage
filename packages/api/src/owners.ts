// Whose each thing is, apart from the place it is in, and giving it to someone else.
import { firstName } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { listItemsAtHome, listMyItems, type MyItem } from './customer';
import type { StuffChoice } from './my-stuff';
import { ownPlaceSchema } from './own-places';
import { ActionError } from './pickups';
import { teamKey, type Inventories, type Inventory } from './teams';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const goesToSchema = z.object({
  owner_id: z.uuid(),
  /** To that person's team, not to them alone. */
  shared: z.boolean(),
  /** The name of the team or the person. Null for the signed-in one. */
  whose: z.string().nullable(),
  /** What is in the way: we store it on this account, or the other could not get to where it is. */
  blocked: z.enum(['stored', 'place']).nullable(),
});
export type GoesTo = z.infer<typeof goesToSchema>;

const whoseThingSchema = z.object({
  /** "The Millers", "Sam Helper". Null: their own. */
  whose: z.string().nullable(),
  /** Change it, sell it and take it off the list. */
  can_change: z.boolean(),
  /** Move it around at home. */
  can_move: z.boolean(),
  /** Who they can give it to. */
  goes_to: z.array(goesToSchema),
});
export type WhoseThing = z.infer<typeof whoseThingSchema>;

/** Null when they cannot see it. */
export async function whoseThing(db: StorageClient, id: string): Promise<WhoseThing | null> {
  const { data, error } = await db.rpc('whose_thing', { p_item_id: id });
  check(error);
  return whoseThingSchema.nullable().parse(data);
}

const whoseInListSchema = z.object({
  item_id: z.uuid(),
  whose: z.string().nullable(),
  /** Whoever has the place has it too. */
  as_place: z.boolean(),
  can_change: z.boolean(),
  can_move: z.boolean(),
});
export type WhoseInList = z.infer<typeof whoseInListSchema>;

/** For a list of things, by their id. */
export async function whoseThings(
  db: StorageClient,
  ids: string[],
): Promise<Record<string, WhoseInList>> {
  // The database answers with at most a thousand at a time.
  const parts = Array.from({ length: Math.ceil(ids.length / 1000) }, (_, i) =>
    ids.slice(i * 1000, (i + 1) * 1000),
  );
  const found = await Promise.all(
    parts.map(async (part) => {
      const { data, error } = await db.rpc('whose_things', { p_item_ids: part });
      check(error);
      return z.array(whoseInListSchema).parse(data);
    }),
  );
  return Object.fromEntries(found.flat().map((w) => [w.item_id, w]));
}

/**
 * "Yours" or "Belongs to Sam Helper", for a thing that is not of whoever has the place it is in.
 * `always`: also when it is, such as in a bin that has an owner of its own.
 */
export const ownerMark = (w: WhoseInList | undefined, always = false): string | undefined =>
  !w || (w.as_place && !always) ? undefined : w.whose === null ? 'Yours' : `Belongs to ${w.whose}`;

export type StuffOfAll = {
  items: MyItem[];
  /** Of the things that are not of whoever the list is about, by their id. */
  owners: Record<string, WhoseInList>;
};

/**
 * What the list of an inventory shows. For a team: everything it owns, and everything in its shared
 * spaces, whoever owns that.
 */
export async function listStuff(
  db: StorageClient,
  { ownerId, team, shared }: Pick<Inventory, 'ownerId' | 'team' | 'shared'>,
): Promise<StuffOfAll> {
  if (team === null) return { items: await listMyItems(db, ownerId, shared), owners: {} };
  const [theirs, inSpaces] = await Promise.all([
    listMyItems(db, ownerId, true),
    listItemsAtHome(db, ownerId, true),
  ]);
  const others = inSpaces.filter((i) => ownerKey(i) !== teamKey(ownerId));
  const owners = await whoseThings(
    db,
    others.map((i) => i.id),
  );
  return { items: [...theirs, ...others], owners };
}

/** Tells the things of a team, and of each person, apart. The same as the key of an inventory. */
export const ownerKey = (item: Pick<MyItem, 'owner_id' | 'shared'>): string =>
  item.shared ? teamKey(item.owner_id) : item.owner_id;

/**
 * Everything on My stuff: what is theirs, what their teams have, and what others share with them. Each
 * thing once. `owners` has those that are on someone else's account.
 */
export async function listAllStuff(db: StorageClient, all: Inventories): Promise<StuffOfAll> {
  const accounts = [...new Set(all.map((i) => i.ownerId))];
  const lists = await Promise.all([
    ...accounts.map((id) => listMyItems(db, id)),
    ...all.filter((i) => i.team !== null).map((i) => listItemsAtHome(db, i.ownerId, true)),
  ]);
  const items = [...new Map(lists.flat().map((i) => [i.id, i])).values()];
  const me = all[0].ownerId;
  const owners = await whoseThings(
    db,
    items.filter((i) => i.owner_id !== me).map((i) => i.id),
  );
  return { items, owners };
}

/** The name of the team or person who has it. Null: their own. */
function ownerName(
  item: Pick<MyItem, 'id' | 'owner_id' | 'shared'>,
  owners: StuffOfAll['owners'],
  all: Inventories,
): string | null {
  const key = ownerKey(item);
  if (key === all[0].key) return null;
  return (
    owners[item.id]?.whose ??
    all.find((i) => i.key === key)?.label ??
    (item.shared ? 'My team' : 'Someone else')
  );
}

/**
 * Whose a thing is, for under its name on My stuff. Left out for most of them: those of the team, or
 * their own when they are on no team or on several.
 */
export function stuffMark(
  item: Pick<MyItem, 'id' | 'owner_id' | 'shared'>,
  owners: StuffOfAll['owners'],
  all: Inventories,
): string | undefined {
  const teams = all.filter((i) => i.team !== null);
  const usual = teams.length === 1 ? teams[0] : all[0];
  if (ownerKey(item) === usual?.key) return undefined;
  const name = ownerName(item, owners, all);
  return name === null ? 'Yours' : `Belongs to ${name}`;
}

/** To filter by whose it is: the teams, "Mine", then the others by name. None when all is of one. */
export function ownerChoices(
  {
    items,
    owners,
  }: { items: Pick<MyItem, 'id' | 'owner_id' | 'shared'>[] } & Pick<StuffOfAll, 'owners'>,
  all: Inventories,
): StuffChoice[] {
  const found = new Map<string, { label: string; rank: number }>();
  for (const i of items) {
    const key = ownerKey(i);
    if (found.has(key)) continue;
    const name = ownerName(i, owners, all);
    found.set(key, { label: name ?? 'Mine', rank: i.shared ? 0 : name === null ? 1 : 2 });
  }
  if (found.size < 2) return [];
  return [...found]
    .sort(([, a], [, b]) => a.rank - b.rank || a.label.localeCompare(b.label))
    .map(([key, { label }]) => ({ key, label }));
}

const placeForThingSchema = ownPlaceSchema.extend({
  owner_id: z.uuid(),
  whose: z.string().nullable(),
});
export type PlaceForThing = z.infer<typeof placeForThingSchema>;

/** Every place at home where they can put it and its owner can get to it. */
export async function listPlacesForThing(db: StorageClient, id: string): Promise<PlaceForThing[]> {
  const { data, error } = await db.rpc('places_for_thing', { p_item_id: id });
  check(error);
  return z.array(placeForThingSchema).parse(data);
}

/** Every place at home where all of these can go. None when one of them cannot be moved. */
export async function listPlacesForThings(
  db: StorageClient,
  ids: readonly string[],
): Promise<PlaceForThing[]> {
  const { data, error } = await db.rpc('places_for_things', { p_ids: [...ids] });
  check(error);
  return z.array(placeForThingSchema).parse(data);
}

const goToSchema = goesToSchema.omit({ blocked: true }).extend({
  /** The ones that can go to them now. */
  item_ids: z.array(z.uuid()),
  /** How many cannot, because we store them on this account. */
  stored: z.number().int(),
  /** How many cannot, because the other could not get to where they are. */
  place: z.number().int(),
});
export type ThingsGoTo = z.infer<typeof goToSchema>;

/** Who several things can be given to. */
export async function listThingsGoTo(
  db: StorageClient,
  ids: readonly string[],
): Promise<ThingsGoTo[]> {
  const { data, error } = await db.rpc('things_go_to', { p_ids: [...ids] });
  check(error);
  return z.array(goToSchema).parse(data);
}

/** All of them or none. */
export async function giveThings(
  db: StorageClient,
  ids: readonly string[],
  to: Pick<GoesTo, 'owner_id' | 'shared'>,
) {
  const { error } = await db.rpc('give_things', {
    p_ids: [...ids],
    p_owner_id: to.owner_id,
    p_shared: to.shared,
  });
  check(error);
}

/** Only its owner can, and not what was sold or handed over. */
export const canGive = (item: Pick<MyItem, 'owner_id' | 'status'>, userId: string | undefined) =>
  item.owner_id === userId && !['sold', 'handed_over', 'returned'].includes(item.status);

/** How many of the chosen things can go to them, when not all can, and what is in the way. */
export function givesHowMany(to: ThingsGoTo, chosen: number): string | undefined {
  const can = to.item_ids.length;
  if (can === chosen) return undefined;
  return [
    can === 0 ? 'None of these can go now.' : `${can} of the ${chosen} can go.`,
    to.stored > 0 &&
      `We store ${to.stored} on your account: bring ${to.stored === 1 ? 'it' : 'them'} home first.`,
    to.place > 0 &&
      `${to.place} ${to.place === 1 ? 'is' : 'are'} in a private place: move ${to.place === 1 ? 'it' : 'them'} to a shared space first.`,
  ]
    .filter(Boolean)
    .join(' ');
}

export async function giveThing(
  db: StorageClient,
  id: string,
  to: Pick<GoesTo, 'owner_id' | 'shared'>,
) {
  const { error } = await db.rpc('give_thing', {
    p_item_id: id,
    p_owner_id: to.owner_id,
    p_shared: to.shared,
  });
  check(error);
}

/** "Make it mine", "Give it to The Millers" */
export const giveLabel = (to: Pick<GoesTo, 'whose'>): string =>
  to.whose === null ? 'Make it mine' : `Give it to ${to.whose}`;

const whoseBinSchema = whoseThingSchema.pick({ whose: true, goes_to: true });
export type WhoseBin = z.infer<typeof whoseBinSchema>;

/** Null when it is not a bin in a shared space, or they cannot see it. */
export async function whoseBin(db: StorageClient, id: string): Promise<WhoseBin | null> {
  const { data, error } = await db.rpc('whose_bin', { p_id: id });
  check(error);
  return whoseBinSchema.nullable().parse(data);
}

const binOwnerSchema = z.object({
  id: z.uuid(),
  person_id: z.uuid(),
  whose: z.string().nullable(),
});
/** Whose a bin is. `whose` is null for the signed-in one. */
export type BinOwner = z.infer<typeof binOwnerSchema>;

/** The bins in someone's shared spaces that belong to one person, by their id. */
export async function listBinOwners(
  db: StorageClient,
  ownerId: string,
): Promise<Record<string, BinOwner>> {
  const { data, error } = await db.rpc('whose_bins', { p_owner_id: ownerId });
  check(error);
  return Object.fromEntries(
    z
      .array(binOwnerSchema)
      .parse(data)
      .map((b) => [b.id, b]),
  );
}

/** To one person, or back to the team. What is in it keeps its owner. */
export async function giveBin(
  db: StorageClient,
  id: string,
  to: Pick<GoesTo, 'owner_id' | 'shared'>,
) {
  const { error } = await db.rpc('give_bin', {
    p_id: id,
    p_owner_id: to.owner_id,
    p_shared: to.shared,
  });
  check(error);
}

/** What giving a bin means, to read before saying yes. */
export const GIVE_BIN_DETAIL =
  'Only the bin changes hands. The things in it keep their owners, and everyone on the team still sees it.';

/** Short, for beside the name of a place in a shared space: "Shared", "Mine", "Sam’s". */
export const placeMark = (owner: Pick<BinOwner, 'whose'> | undefined): string =>
  !owner ? 'Shared' : owner.whose === null ? 'Mine' : `${firstName(owner.whose).split('@')[0]}’s`;

/** What stops it, in words. Undefined when nothing does. */
export const giveBlocked = ({ blocked }: Pick<GoesTo, 'blocked'>): string | undefined =>
  blocked === 'stored'
    ? 'We store it on your account. Bring it home first.'
    : blocked === 'place'
      ? 'It is in a private place. Move it to a shared space first.'
      : undefined;

/** What it means, to read before saying yes. */
export function giveDetail(
  to: Pick<GoesTo, 'owner_id' | 'shared' | 'whose'>,
  userId: string,
  many = false,
): string {
  const mine = to.owner_id === userId;
  const [it, goes, sells, is] = many
    ? ['them', 'They go', 'they sell', 'they are']
    : ['it', 'It goes', 'it sells', 'it is'];
  if (to.shared)
    return mine
      ? `Everyone on the team sees ${it}, and those who manage can change and sell ${it}. Money from a sale still comes to you.`
      : `${goes} to the account of ${to.whose}, with the money if ${sells}. Only the person who has that account can give ${it} back.`;
  if (mine)
    return `Only you can change or sell ${it} then. The team still sees ${it} while ${is} in a shared space.`;
  return `Only ${firstName(to.whose ?? 'they')} can change or sell ${it} then, and gets the money. You cannot take ${it} back yourself.`;
}
