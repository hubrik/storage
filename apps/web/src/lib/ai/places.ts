import 'server-only';
import {
  addOwnPlace,
  addOwnThings,
  askToDelete,
  changeOwnPlaceKind,
  deleteThings,
  getMyItem,
  getSiteMap,
  GIVE_BIN_DETAIL,
  giveBin,
  labelOwn,
  listBinOwners,
  listOwnPlaces,
  makeOwnLabels,
  mapDoorSchema,
  moveOwnFloor,
  moveOwnPlace,
  moveOwnThing,
  pickupOwnPlace,
  pickupOwnThing,
  removeOwnPlace,
  renameOwnPlace,
  saveMap,
  saveShelf,
  setPlaceSize,
  shareOwnPlace,
  whoseBin,
  type BinOwner,
} from '@storage/api';
import {
  isRoom,
  nestedPlaces,
  PLACE_KIND,
  placeLine,
  placeNeedsLabel,
  slotOneOnRight,
  withInside,
  type OwnPlace,
} from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { addTool, dollars, OF, ownerOf, page, toCents, type Asker } from './tool';

const placeId = z.uuid().describe('The id of a place at home, from list_places');
const thingId = z.uuid().describe('The id of a thing at home, from find_things');
/** The tools keep the word they started with, so what an AI learned about them stays right. */
const SHELF = 'shelf: what the person sees as a locker';
const inches = z.number().int().min(1).max(12_000);

async function onePlace(me: Asker, owner: string, id: string) {
  const places = await listOwnPlaces(me.db, owner);
  const place = places.find((p) => p.id === id);
  if (!place) throw new Error('There is no such place at home. See list_places.');
  return { places, place };
}

const shown = (p: OwnPlace, owner?: BinOwner) => ({
  id: p.id,
  kind: PLACE_KIND[p.kind].toLowerCase(),
  name: p.name,
  belongs_to_the_team: (p.shared && !owner) || undefined,
  // A bin in a shared space, which the team still sees.
  belongs_to: owner && (owner.whose ?? 'this person'),
  things: p.things,
  label: p.label ?? undefined,
  no_label_yet: placeNeedsLabel(p) || undefined,
  inches: p.width || p.height ? { width: p.width, depth: p.depth, height: p.height } : undefined,
  shelf: p.levels ? { levels: p.levels, side_by_side: p.slots } : undefined,
  level: p.level ?? undefined,
});

/** For what someone keeps at home. Our staff never see it. */
export function placeTools(server: McpServer, me: Asker) {
  addTool(server, me, 'list_places', {
    title: 'List places at home',
    description:
      'The places the person listed at home, such as a house with its floors, areas, lockers and bins. `depth` says how deep each is inside the one before it. What belongs to the team is seen by everyone on it. For what is in one, use find_things with its place_id.',
    kind: 'look',
    input: { ...OF },
    run: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      const [places, bins] = await Promise.all([
        listOwnPlaces(me.db, owner),
        listBinOwners(me.db, owner),
      ]);
      return nestedPlaces(places).map(({ place, depth }) => ({
        depth,
        ...shown(place, bins[place.id]),
      }));
    },
  });

  addTool(server, me, 'add_place', {
    title: 'Add a place at home',
    description:
      'Adds a place. A whole place such as "Home" goes in nothing. In a place go floors, areas and bins; in a floor, areas, lockers and bins; in an area (a room), lockers and bins; in a locker, bins. A label on a bin is optional: it is for finding things with a scan.',
    kind: 'change',
    input: {
      kind: z.enum(['place', 'floor', 'area', 'shelf', 'bin']).describe(SHELF),
      name: z.string(),
      in_place_id: z.uuid().optional().describe('What it is in. Leave out for a whole place.'),
      label_code: z.string().optional().describe('The code on the blank label stuck on it'),
      for_the_team: z
        .boolean()
        .default(false)
        .describe(
          'For a whole place: it belongs to the team, and everyone on it sees it. Anything else is like what it is in.',
        ),
      ...OF,
    },
    run: async (_, a) => {
      const kind = ({ place: 'site', area: 'locker' } as const)[a.kind as 'place' | 'area'];
      const owner = await ownerOf(me, a.of);
      await addOwnPlace(me.db, {
        id: a.newId,
        kind: kind ?? (a.kind as 'floor' | 'shelf' | 'bin'),
        name: a.name,
        parentId: a.in_place_id ?? null,
        labelCode: a.label_code,
        ownerId: owner === me.userId ? undefined : owner,
        shared: a.for_the_team,
      });
      return { done: true, id: a.newId, page: page(`/places/${a.newId}`) };
    },
  });

  addTool(server, me, 'edit_place', {
    title: 'Rename, move or measure a place at home',
    description:
      'Changes the name or size of a place, or moves it with everything in it into another. A floor moves up or down in its building. One added as the wrong kind can become another, with everything in it: an area a floor and back (a new floor is the top one), and a locker, a bin and an area each other. Nothing but things can be in a new bin, and only bins and things in a new locker. A locker or bin in an area becomes an area beside it. Send only what changes.',
    kind: 'change',
    input: {
      place_id: placeId,
      name: z.string().optional(),
      into_place_id: z.uuid().optional(),
      kind: z
        .enum(['floor', 'area', 'shelf', 'bin'])
        .optional()
        .describe(`What it becomes. ${SHELF}`),
      floor: z.enum(['up', 'down']).optional(),
      size: z
        .object({
          width: inches.nullable(),
          depth: inches.nullable(),
          height: inches.nullable(),
        })
        .optional()
        .describe('In whole inches. Null where it is not known; width and depth go together.'),
    },
    run: async (_, a) => {
      if (a.name !== undefined) await renameOwnPlace(me.db, a.place_id, a.name);
      if (a.into_place_id) await moveOwnPlace(me.db, a.place_id, a.into_place_id);
      if (a.kind)
        await changeOwnPlaceKind(me.db, a.place_id, a.kind === 'area' ? 'locker' : a.kind);
      if (a.floor) await moveOwnFloor(me.db, a.place_id, a.floor === 'up');
      if (a.size) await setPlaceSize(me.db, a.place_id, a.size);
      return 'Done.';
    },
  });

  addTool(server, me, 'share_place', {
    title: 'Give a place at home to the team, or take it back',
    description:
      'A shared place belongs to the team, with everything in it: everyone on the team sees it. Works for a whole place, a floor or an area in the person’s own account. For one bin in a shared place, see change_bin_owner. For who is on the team, see get_team.',
    kind: 'change',
    input: {
      place_id: placeId,
      with_the_team: z.boolean().describe('false makes it only theirs again'),
    },
    ask: async (_, a) => {
      const { places, place } = await onePlace(me, me.userId, a.place_id);
      const what = `${placeLine(places, place.id)}, with everything in it`;
      return a.with_the_team
        ? `Share ${what}. It belongs to the team then: everyone on it sees it, and those who manage can change it. This account still pays, and gets the money from sales.`
        : `Make ${what}, only theirs. The team stops seeing it, except people who see everything.`;
    },
    run: async (_, a) => {
      await shareOwnPlace(me.db, a.place_id, a.with_the_team);
      return 'Done.';
    },
  });

  const binTo = async (a: { place_id: string; owner_id?: string; the_team: boolean }) => {
    const bin = await whoseBin(me.db, a.place_id);
    if (!bin) throw new Error('Only a bin in a shared place can have its own owner.');
    const to = bin.goes_to.find(
      (g) => g.shared === a.the_team && (a.the_team || g.owner_id === a.owner_id),
    );
    if (to) return to;
    const who = bin.goes_to.map((g) =>
      g.shared ? `the team (${g.whose})` : `${g.whose ?? 'this person'} (owner_id ${g.owner_id})`,
    );
    throw new Error(
      who.length > 0
        ? `It can go to: ${who.join(', ')}.`
        : 'They cannot change whose it is. Its owner can, or the person whose account holds the team.',
    );
  };
  addTool(server, me, 'change_bin_owner', {
    title: 'Change whose a bin is',
    description:
      'Gives a bin in a shared place to one person on the team, or back to the team. Only the bin: what is in it keeps its owner (see change_owner), and the team still sees it. Leave out owner_id to learn who it can go to.',
    kind: 'change',
    input: {
      place_id: placeId,
      owner_id: z.uuid().optional().describe('The person. Leave out for the team.'),
      the_team: z.boolean().default(false).describe('true: to the team'),
    },
    ask: async (_, a) => {
      const to = await binTo(a);
      const { data } = await me.db.from('locations').select('name').eq('id', a.place_id).single();
      const name = data?.name ?? 'the bin';
      return `${to.whose === null ? `Make ${name} their own` : `Give ${name} to ${to.whose}`}. ${GIVE_BIN_DETAIL}`;
    },
    run: async (_, a) => {
      await giveBin(me.db, a.place_id, await binTo(a));
      return 'Done.';
    },
  });

  addTool(server, me, 'remove_place', {
    title: 'Remove a place at home',
    description:
      'Removes a place with the empty places in it. Refused while there are things in it.',
    kind: 'remove',
    input: { place_id: placeId, ...OF },
    ask: async (_, a) => {
      const { places, place } = await onePlace(me, await ownerOf(me, a.of), a.place_id);
      const inside = withInside(places, place.id).slice(1);
      return `Remove ${placeLine(places, place.id)}${inside.length ? `, with ${inside.map((p) => p.name).join(', ')} in it` : ''}. This cannot be undone.`;
    },
    run: async (_, a) => {
      const { places } = await onePlace(me, await ownerOf(me, a.of), a.place_id);
      await removeOwnPlace(me.db, places, a.place_id);
      return 'Removed.';
    },
  });

  addTool(server, me, 'add_things_at_home', {
    title: 'List things at home',
    description:
      'Adds things to a place at home. They go on the list of what the person owns; nothing is stored or picked up. Photos are added on the page of the thing.',
    kind: 'change',
    input: {
      place_id: placeId,
      things: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(120),
            size: z.enum(['small', 'medium', 'large', 'oversized']).default('medium'),
            brand: z.string().trim().max(60).optional(),
            model: z.string().trim().max(80).optional(),
            worth: dollars.optional().describe('What it would sell for second-hand, in dollars'),
            replacement_cost: dollars
              .optional()
              .describe('What it would cost to buy again, new, in dollars'),
          }),
        )
        .min(1)
        .max(100),
      their_own: z
        .boolean()
        .default(false)
        .describe('In a shared space: they belong to this person, not to the team'),
    },
    run: async (_, a) => {
      const things = a.things.map((t) => ({
        id: randomUUID(),
        title: t.name,
        size: t.size,
        brand: t.brand,
        model: t.model,
        estimate: t.worth === undefined ? undefined : toCents(t.worth),
        replacement: t.replacement_cost === undefined ? undefined : toCents(t.replacement_cost),
        own: a.their_own,
      }));
      await addOwnThings(me.db, a.place_id, things);
      return { done: true, things: things.map((t) => ({ id: t.id, name: t.title })) };
    },
  });

  addTool(server, me, 'move_things_at_home', {
    title: 'Move things at home',
    description: 'Moves things at home to another place at home.',
    kind: 'change',
    input: { ids: z.array(thingId).min(1).max(100), into_place_id: placeId },
    run: async (_, a) => {
      for (const id of a.ids) await moveOwnThing(me.db, id, a.into_place_id);
      return 'Moved.';
    },
  });

  addTool(server, me, 'delete_thing', {
    title: 'Delete a thing',
    description:
      'For something the person no longer has, or added by mistake. Only a thing at home, or one that was not picked up yet: that comes off its pickup too. Its details and photos go too.',
    kind: 'remove',
    input: { id: thingId },
    ask: async (_, a) => {
      const { question, detail } = askToDelete([await getMyItem(me.db, a.id)]);
      return `${question} ${detail}`;
    },
    run: async (_, a) => {
      await deleteThings(me.db, [a.id]);
      return 'Deleted.';
    },
  });

  addTool(server, me, 'change_pickup_list', {
    title: 'Put things at home on the pickup list',
    description:
      'Puts things at home, or everything in a place, on the list of what we pick up next, or takes them off. This books nothing: use book_pickup for that.',
    kind: 'change',
    input: {
      ids: z.array(thingId).max(100).default([]),
      place_id: placeId.optional(),
      on: z.boolean().describe('false takes them off the list'),
    },
    run: async (_, a) => {
      if (!a.place_id && a.ids.length === 0) throw new Error('Say which things, or which place.');
      for (const id of a.ids) await pickupOwnThing(me.db, id, a.on);
      const more = a.place_id ? await pickupOwnPlace(me.db, a.place_id, a.on) : 0;
      return { done: true, things: a.ids.length + more };
    },
  });

  addTool(server, me, 'make_labels', {
    title: 'Make labels to print',
    description: 'Makes blank labels for bins, lockers and things at home. The person prints them.',
    kind: 'change',
    input: { count: z.number().int().min(1).max(100) },
    run: async (_, a) => {
      await makeOwnLabels(me.db, a.count);
      return { done: true, print_them_at: page('/places/labels') };
    },
  });

  addTool(server, me, 'attach_label', {
    title: 'Attach a label at home',
    description:
      'Links the blank label that is stuck on a bin, locker, area, floor, whole place or thing at home to it. A label that was on it stops working.',
    kind: 'change',
    input: {
      code: z.string().min(4).max(200).describe('The code printed on the label'),
      kind: z.enum(['bin', 'shelf', 'area', 'floor', 'place', 'thing']).describe(SHELF),
      id: z.uuid().describe('What the label is on'),
    },
    run: async (_, a) => {
      const kind =
        a.kind === 'thing' ? 'item' : a.kind === 'bin' || a.kind === 'shelf' ? a.kind : 'room';
      await labelOwn(me.db, a.code, { kind, id: a.id });
      return 'Attached.';
    },
  });

  addTool(server, me, 'get_map', {
    title: 'Look at the map of a place at home',
    description:
      'The floor plan of a whole place, floor or area: its size and where what is in it stands. In inches, from the top left corner. For a locker: its levels, the bins on each, and which end slot 1 is for someone in the middle of the room.',
    kind: 'look',
    input: { place_id: placeId, ...OF },
    run: async (_, a) => {
      const { places, place } = await onePlace(me, await ownerOf(me, a.of), a.place_id);
      // The map comes for the whole place at once.
      let top = place;
      for (let up; (up = places.find((p) => p.id === top.parent_id));) top = up;
      const map = await getSiteMap(me.db, top.id);
      const drawn = map.find((p) => p.id === place.id);
      return {
        this: drawn,
        slot_1_is_on_the:
          drawn?.kind === 'shelf' ? (slotOneOnRight(map, drawn) ? 'right' : 'left') : undefined,
        in_it: map.filter((p) => p.parent_id === place.id),
      };
    },
  });

  addTool(server, me, 'arrange_map', {
    title: 'Arrange the map of a place at home',
    description:
      'Saves the floor plan of a whole place, floor or area. This replaces the plan, so start from get_map and send everything that stands in it. All in inches.',
    kind: 'change',
    input: {
      place_id: placeId,
      width: inches,
      depth: inches,
      door: mapDoorSchema.nullable(),
      cutouts: z
        .array(z.object({ x: z.number().int(), y: z.number().int(), width: inches, depth: inches }))
        .max(20)
        .default([])
        .describe('Parts of the rectangle that are not in the room'),
      places: z.array(
        z.object({
          id: z.uuid(),
          x: z.number().int(),
          y: z.number().int(),
          width: inches,
          depth: inches,
          resize: z
            .boolean()
            .optional()
            .describe('For an area: true changes its size to this. Otherwise it only moves.'),
        }),
      ),
      ...OF,
    },
    run: async (_, a) => {
      const { place } = await onePlace(me, await ownerOf(me, a.of), a.place_id);
      if (!isRoom(place.kind)) throw new Error('Only a whole place, a floor or an area has a map.');
      await saveMap(me.db, {
        roomId: a.place_id,
        width: a.width,
        depth: a.depth,
        door: a.door,
        cutouts: a.cutouts,
        places: a.places,
      });
      return { done: true, page: page(`/places/map/${a.place_id}`) };
    },
  });

  addTool(server, me, 'arrange_shelf', {
    title: 'Arrange a locker at home',
    description:
      'Saves how many levels a locker has and where each bin in it is. Level 1 is the lowest. Slot 1 is at the left end or the right end for someone in the middle of the room: get_map says which. This replaces the arrangement, so send every bin.',
    kind: 'change',
    input: {
      shelf_id: placeId,
      levels: z.number().int().min(1).max(12),
      side_by_side: z.number().int().min(1).max(60).describe('How many bins fit on one level'),
      bins: z.array(
        z.object({
          id: z.uuid(),
          level: z.number().int().min(1),
          slot: z.number().int().min(1),
        }),
      ),
    },
    run: async (_, a) => {
      await saveShelf(me.db, {
        shelfId: a.shelf_id,
        levels: a.levels,
        slots: a.side_by_side,
        bins: a.bins,
      });
      return 'Saved.';
    },
  });
}
