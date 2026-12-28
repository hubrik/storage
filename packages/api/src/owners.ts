// Whose each thing is, apart from the place it is in, and giving it to someone else.
import { firstName } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { listItemsAtHome, listMyItems, type MyItem } from './customer';
import type { StuffChoice } from './my-stuff';
import { ownPlaceSchema } from './own-places';
import { ActionError } from './pickups';
import { teamKey, type Inventory } from './teams';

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
  if (ids.length === 0) return {};
  const { data, error } = await db.rpc('whose_things', { p_item_ids: ids });
  check(error);
  return Object.fromEntries(
    z
      .array(whoseInListSchema)
      .parse(data)
      .map((w) => [w.item_id, w]),
  );
}

/** "Yours" or "Belongs to Sam Helper", for a thing that is not of whoever has the place it is in. */
export const ownerMark = (w: WhoseInList | undefined): string | undefined =>
  !w || w.as_place ? undefined : w.whose === null ? 'Yours' : `Belongs to ${w.whose}`;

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

/** To filter by whose it is: the team, "Mine", then the others by name. None when all is the team's. */
export function ownerChoices(
  {
    items,
    owners,
  }: { items: Pick<MyItem, 'id' | 'owner_id' | 'shared'>[] } & Pick<StuffOfAll, 'owners'>,
  { ownerId, team }: { ownerId?: string; team: string | null },
): StuffChoice[] {
  const others = new Map<string, string | null>();
  for (const i of items) {
    const whose = owners[i.id];
    if (whose) others.set(ownerKey(i), whose.whose);
  }
  if (!ownerId || team === null || others.size === 0) return [];
  return [
    { key: teamKey(ownerId), label: team },
    ...[...others]
      .sort(([, a], [, b]) => (a ?? '').localeCompare(b ?? ''))
      .map(([key, whose]) => ({ key, label: whose ?? 'Mine' })),
  ];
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

/** What stops it, in words. Undefined when nothing does. */
export const giveBlocked = ({ blocked }: Pick<GoesTo, 'blocked'>): string | undefined =>
  blocked === 'stored'
    ? 'We store it on your account. Bring it home first.'
    : blocked === 'place'
      ? 'It is in a private place. Move it to a shared space first.'
      : undefined;

/** What it means, to read before saying yes. */
export function giveDetail(to: GoesTo, userId: string): string {
  const mine = to.owner_id === userId;
  if (to.shared)
    return mine
      ? 'Everyone on the team sees it, and those who manage can change and sell it. Money from a sale still comes to you.'
      : `It goes to the account of ${to.whose}, with the money if it sells. Only the person who has that account can give it back.`;
  if (mine)
    return 'Only you can change or sell it then. The team still sees it while it is in a shared space.';
  return `Only ${firstName(to.whose ?? 'they')} can change or sell it then, and gets the money. You cannot take it back yourself.`;
}
