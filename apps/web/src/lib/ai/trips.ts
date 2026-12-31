import 'server-only';
import {
  agreementToAccept,
  binNames,
  bookDelivery,
  bookDropOff,
  bookPickup,
  cancelDelivery,
  cancelPickup,
  DELIVERY_AT_THE_DOOR,
  deliveryPriceLine,
  getBinsToDeliver,
  getLastAddress,
  getLastPickupAddress,
  getMyOpenDelivery,
  getMyOpenPickup,
  getPickupDates,
  getPickupPrice,
  getPublicPrices,
  getVisitTimes,
  listMyItems,
  listSites,
  needsCard,
  pickupDaysToOffer,
  pickupPriceLine,
  pickupWhen,
  siteLabel,
  thingsToCollect,
} from '@storage/api';
import { dayName, formatCents, windowLabel } from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { addTool, OF, ownerOf, page, type Asker } from './tool';

const WHAT = {
  thing_ids: z
    .array(z.uuid())
    .max(100)
    .default([])
    .describe('Things that are ready to go, from get_pickup'),
  new_things: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        size: z.enum(['small', 'medium', 'large', 'oversized']).optional(),
        for_the_team: z.boolean().optional().describe('It belongs to the team, not to one person'),
      }),
    )
    .max(100)
    .default([])
    .describe('Things STOR.IST does not know yet'),
  notes: z.string().max(1000).optional().describe('For the driver or our staff'),
};
type What = {
  thing_ids: string[];
  new_things: {
    name: string;
    size?: 'small' | 'medium' | 'large' | 'oversized';
    for_the_team?: boolean;
  }[];
};

/** What goes along: what we know already by its name, and what is new. */
async function goods(me: Asker, owner: string, what: What) {
  const ready = thingsToCollect(await listMyItems(me.db, owner));
  const known = [...new Set(what.thing_ids)].map((id) => {
    const thing = ready.find((t) => t.id === id);
    if (!thing)
      throw new Error(
        `${id} is not ready to go. Put a thing at home on the list with change_pickup_list first.`,
      );
    return { id, title: thing.title, size: thing.size };
  });
  const things = [
    ...known,
    ...what.new_things.map((t) => ({
      id: randomUUID(),
      title: t.name,
      size: t.size,
      shared: t.for_the_team,
    })),
  ];
  if (things.length === 0) throw new Error('Say at least one thing to send.');
  return things;
}

const mine = (me: Asker, owner: string) => (owner === me.userId ? undefined : owner);

/** What storing costs once it is here. */
async function storageLine(me: Asker): Promise<string> {
  const p = await getPublicPrices(me.db);
  return `Storage is then ${formatCents(p.bin_price_cents)} a month for a bin, ${formatCents(p.shelf_price_cents)} for a thing on a shelf and ${formatCents(p.oversized_price_cents)} for an oversized one. Taking in costs ${formatCents(p.bin_intake_fee_cents)} for each bin and ${formatCents(p.intake_fee_cents)} for each thing outside one, once.`;
}

const names = (things: { title: string }[]) => things.map((t) => t.title).join(', ');

/** Between their home and our storage. */
export function tripTools(server: McpServer, me: Asker) {
  addTool(server, me, 'get_pickup', {
    title: 'Look at pickups',
    description:
      'The booked pickup or drop-off, if there is one. Also what is needed to book one: our sites with their pickup days, price and times to drop things off, which things are ready to go, and the last address.',
    kind: 'look',
    input: { ...OF },
    run: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      const [open, items, sites, address, card, agreement] = await Promise.all([
        getMyOpenPickup(me.db, owner),
        listMyItems(me.db, owner),
        listSites(me.db),
        getLastPickupAddress(me.db, owner),
        owner === me.userId ? needsCard(me.db, owner) : false,
        owner === me.userId ? agreementToAccept(me.db, owner) : null,
      ]);
      const zone = sites.find((s) => s.id === open?.site_id)?.timezone;
      return {
        booked: open && {
          pickup_id: open.id,
          how: open.window ? 'They bring it to us' : 'We pick it up',
          when: pickupWhen(open, zone),
          address: open.address,
          notes: open.notes,
          price: formatCents(open.price_cents),
          things: open.pickup_items.map((p) => p.item.title),
        },
        first: [
          card && `They have to add a card first, at ${page('/money')}.`,
          agreement &&
            `They have to read and accept the storage agreement first, when they book at ${page('/pickups')}.`,
        ].filter(Boolean),
        ready_to_go: thingsToCollect(items).map((t) => ({ id: t.id, name: t.title, size: t.size })),
        last_address: address,
        sites: await Promise.all(
          sites.map(async (s) => {
            const [days, price, times] = await Promise.all([
              getPickupDates(me.db, s.id, pickupDaysToOffer(s)),
              getPickupPrice(me.db, s.id),
              getVisitTimes(me.db, s.id),
            ]);
            return {
              site_id: s.id,
              name: siteLabel(s, sites),
              address: s.address,
              pickup_days: days,
              pickup_price: formatCents(price),
              drop_off_times: times.map((t) => ({
                time_id: t.id,
                when: windowLabel(t, s.timezone),
              })),
            };
          }),
        ),
      };
    },
  });

  addTool(server, me, 'book_pickup', {
    title: 'Book a pickup',
    description: 'We come to the door and take things to storage. One can be booked at a time.',
    kind: 'change',
    input: {
      site_id: z.uuid().describe('From get_pickup'),
      date: z.iso.date().describe('One of the pickup_days'),
      address: z.string().describe('The street address, with the city'),
      ...WHAT,
      ...OF,
    },
    ask: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      const [things, price, storage] = await Promise.all([
        goods(me, owner, a),
        getPickupPrice(me.db, a.site_id),
        storageLine(me),
      ]);
      return [
        `Book a pickup on ${dayName(a.date)} at ${a.address}, for: ${names(things)}.`,
        pickupPriceLine(price) ?? 'The pickup is free.',
        storage,
      ].join(' ');
    },
    run: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      await bookPickup(me.db, {
        pickupId: a.newId,
        siteId: a.site_id,
        date: a.date,
        address: a.address,
        notes: a.notes,
        things: await goods(me, owner, a),
        ownerId: mine(me, owner),
      });
      return { done: true, pickup_id: a.newId, page: page('/pickups') };
    },
  });

  addTool(server, me, 'book_drop_off', {
    title: 'Book a time to bring things to us',
    description: 'The person brings their things to our storage. The visit is free.',
    kind: 'change',
    input: { time_id: z.uuid().describe('From drop_off_times in get_pickup'), ...WHAT, ...OF },
    ask: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      const [things, sites, storage] = await Promise.all([
        goods(me, owner, a),
        listSites(me.db),
        storageLine(me),
      ]);
      for (const site of sites) {
        const time = (await getVisitTimes(me.db, site.id)).find((t) => t.id === a.time_id);
        if (time)
          return `Book ${windowLabel(time, site.timezone)} to bring this to ${site.address ?? siteLabel(site, sites)}: ${names(things)}. The visit is free. ${storage}`;
      }
      throw new Error('That time is not open any more. See get_pickup for the others.');
    },
    run: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      await bookDropOff(me.db, {
        pickupId: a.newId,
        windowId: a.time_id,
        notes: a.notes,
        things: await goods(me, owner, a),
        ownerId: mine(me, owner),
      });
      return { done: true, pickup_id: a.newId, page: page('/drop-off') };
    },
  });

  addTool(server, me, 'cancel_pickup', {
    title: 'Cancel a pickup or drop-off',
    description: 'Free. The things stay on the list to send later.',
    kind: 'remove',
    input: { pickup_id: z.uuid().describe('From get_pickup') },
    run: async (_, a) => {
      await cancelPickup(me.db, a.pickup_id);
      return 'Cancelled.';
    },
  });

  addTool(server, me, 'get_delivery', {
    title: 'Look at deliveries',
    description:
      'The booked delivery, if there is one. Also what is needed to book one: the bins we can bring to the door with what is in them, the days and the price.',
    kind: 'look',
    input: { ...OF },
    run: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      const [open, bins, sites, address] = await Promise.all([
        getMyOpenDelivery(me.db, owner),
        getBinsToDeliver(me.db, mine(me, owner)),
        listSites(me.db),
        getLastAddress(me.db, owner),
      ]);
      const used = sites.filter((s) => bins.some((b) => b.site_id === s.id));
      return {
        booked: open && {
          delivery_id: open.id,
          bins: binNames(open.bins),
          when: dayName(open.delivery_date),
          address: open.address,
          price: formatCents(open.price_cents),
        },
        at_the_door: DELIVERY_AT_THE_DOOR,
        last_address: address,
        bins: bins.map((b) => ({
          bin_id: b.id,
          name: b.name,
          site_id: b.site_id,
          price_of_the_trip: formatCents(b.price_cents),
          things: b.things,
          sold_things_that_stay_with_us: b.sold || undefined,
        })),
        days: await Promise.all(
          used.map(async (s) => ({
            site_id: s.id,
            days: await getPickupDates(me.db, s.id, pickupDaysToOffer(s)),
          })),
        ),
      };
    },
  });

  addTool(server, me, 'book_delivery', {
    title: 'Have bins delivered',
    description: 'We bring whole stored bins to the door. All bins have to be at the same site.',
    kind: 'change',
    input: {
      bin_ids: z.array(z.uuid()).min(1).max(100).describe('From get_delivery'),
      date: z.iso.date().describe('One of the days of their site'),
      address: z.string().describe('The street address, with the city'),
      notes: z.string().max(1000).optional().describe('For the driver'),
      ...OF,
    },
    ask: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      const bins = (await getBinsToDeliver(me.db, mine(me, owner))).filter((b) =>
        a.bin_ids.includes(b.id),
      );
      if (bins.length !== new Set(a.bin_ids).size)
        throw new Error('We cannot bring one of those bins. See get_delivery for those we can.');
      return [
        `Deliver ${binNames(bins)} on ${dayName(a.date)} to ${a.address}, with ${bins.flatMap((b) => b.things).join(', ')}.`,
        deliveryPriceLine(Math.max(...bins.map((b) => b.price_cents))),
        DELIVERY_AT_THE_DOOR,
      ].join(' ');
    },
    run: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      await bookDelivery(me.db, {
        deliveryId: a.newId,
        binIds: a.bin_ids,
        date: a.date,
        address: a.address,
        notes: a.notes,
        ownerId: mine(me, owner),
      });
      return { done: true, delivery_id: a.newId, page: page('/deliveries') };
    },
  });

  addTool(server, me, 'cancel_delivery', {
    title: 'Cancel a delivery',
    description: 'Free, until the bins are in the van. They stay stored.',
    kind: 'remove',
    input: { delivery_id: z.uuid().describe('From get_delivery') },
    run: async (_, a) => {
      await cancelDelivery(me.db, a.delivery_id);
      return 'Cancelled.';
    },
  });
}
