import 'server-only';
import {
  askHost,
  bookHostCollection,
  cancelHostVisit,
  findHosts,
  getHostStorage,
  getHostTimes,
  giveHostNotice,
  moveHostVisit,
  type HostStorageStay,
} from '@storage/api';
import {
  bringLine,
  count,
  formatCents,
  HOST_PAY_WORDS,
  hostBillWords,
  hostPaymentStatus,
  hostPeriod,
  hostRules,
  hoursLines,
  isLive,
  nextRentLine,
  noticeLine,
  quoteLine,
  ratingLine,
  renterVisitWords,
  stop,
  visitDays,
  visitWhen,
} from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addTool, page, type Asker } from './tool';

const HERE = '/transfer/host';
const AMOUNT = {
  bins: z.number().int().min(0).max(999).describe('How many bins they bring.'),
  large_things: z.number().int().min(0).max(99).describe('How many that do not fit in a bin.'),
};
const starts_at = z.string().describe('One of the times from list_host_times, unchanged.');

/** Never the code: they show that to the host at the door themselves. */
const told = (s: HostStorageStay) => ({
  storage_id: s.id,
  host_id: s.application_id,
  host: s.host,
  part_of_town: s.area,
  address: s.address,
  opening_times: hoursLines(s.opening),
  notice: s.notice_by && s.ends_on ? noticeLine(s.notice_by, s.ends_on, 'renter', s.host) : null,
  host_has_to_stop: s.leaving && {
    why: s.leaving.reason,
    collect_by: s.ends_on,
    asked_us_to_collect: s.leaving.asked_us,
  },
  next_payment: s.rent && nextRentLine(s.rent, s.ends_on),
  things: s.things.map((t) => ({
    id: t.id,
    name: t.title,
    bin: s.bins.find((b) => b.id === t.bin_id)?.name ?? null,
  })),
  visit: s.visit && {
    visit_id: s.visit.id,
    planned: isLive(s.visit.status),
    ...renterVisitWords(s.visit, s.host, s.timezone),
    the_host_wrote: s.visit.ended_by === 'host' ? s.visit.words : undefined,
  },
});

async function stayOf(me: Asker, fits: (s: HostStorageStay) => boolean): Promise<HostStorageStay> {
  const stay = (await getHostStorage(me.db)).stays.find(fits);
  if (!stay) throw new Error('They have no such storage or visit at a host. See get_host_storage.');
  return stay;
}

/** Of a host they store with, or can find. */
async function timezoneOf(me: Asker, hostId: string): Promise<string> {
  const { can_find, stays } = await getHostStorage(me.db);
  const stay = stays.find((s) => s.application_id === hostId);
  if (stay) return stay.timezone;
  const hosts = can_find
    ? (await Promise.all([findHosts(me.db, 1, 0), findHosts(me.db, 0, 1)])).flat()
    : [];
  const host = hosts.find((h) => h.id === hostId);
  if (!host) throw new Error('That host has no room now. See find_hosts.');
  return host.timezone;
}

/** Storing with a host: someone near them with a dry, locked space. */
export function hostStorageTools(server: McpServer, me: Asker) {
  addTool(server, me, 'get_host_storage', {
    title: 'Look at what they store with a host',
    description:
      'A host is another customer with a dry, locked space who stores people’s things for a fee. What this person stores with one, the visit that is planned, and what they paid. To check a handover they use the page themselves.',
    kind: 'look',
    input: {},
    run: async () => {
      const { can_find, card, notice_days, payments, stays } = await getHostStorage(me.db);
      return {
        can_find_a_host: can_find,
        page: page(HERE),
        rules: hostRules(notice_days),
        storage: stays.map(told),
        has_a_card: card,
        payments: payments.map((p) => ({
          host: p.host,
          amount: formatCents(p.amount_cents),
          rent_for: p.from && p.to ? hostPeriod(p.from, p.to) : null,
          for: p.lines.map(hostBillWords),
          how: hostPaymentStatus(p),
        })),
      };
    },
  });

  addTool(server, me, 'find_hosts', {
    title: 'Find a host with room',
    description: 'Hosts with room for this much, the lowest price first.',
    kind: 'look',
    input: AMOUNT,
    run: async (_me, { bins, large_things }) =>
      (await findHosts(me.db, bins, large_things)).map((h) => ({
        host_id: h.id,
        host: h.host,
        part_of_town: h.area,
        about: h.intro,
        price: quoteLine(h, bins, large_things),
        rating: ratingLine(h.rating),
        reviews: h.said.map((r) => ({ by: r.by, stars: r.stars, words: r.words })),
        opening_times: hoursLines(h.opening),
      })),
  });

  addTool(server, me, 'list_host_times', {
    title: 'List when a host is free',
    description: 'The times in the next three weeks that they can come to a host.',
    kind: 'look',
    input: { host_id: z.uuid() },
    run: async (_me, { host_id }) => {
      const [slots, timezone] = await Promise.all([
        getHostTimes(me.db, host_id),
        timezoneOf(me, host_id),
      ]);
      return visitDays(slots, timezone).map((d) => ({
        day: d.name,
        times: d.times.map((t) => ({ time: t.label, starts_at: t.at })),
      }));
    },
  });

  addTool(server, me, 'ask_host', {
    title: 'Ask a host to store things',
    description:
      'Asks one host to store things, with the time they come. The host answers within 3 days. It takes a card, which is charged when both confirm what came in.',
    kind: 'change',
    input: {
      host_id: z.uuid(),
      ...AMOUNT,
      what: z.string().min(3).max(1000).describe('What they bring. The host reads it.'),
      starts_at,
    },
    ask: async (_me, g) => {
      const [hosts, { notice_days }] = await Promise.all([
        findHosts(me.db, g.bins, g.large_things),
        getHostStorage(me.db),
      ]);
      const h = hosts.find((one) => one.id === g.host_id);
      if (!h) throw new Error('That host has no room for this. See find_hosts.');
      return [
        `Ask ${h.host} in ${h.area} to store ${bringLine(g.bins, g.large_things)}, and come ${stop(visitWhen(g.starts_at, h.timezone))}`,
        `They read: "${g.what}"`,
        `Price: ${quoteLine(h, g.bins, g.large_things)} ${HOST_PAY_WORDS}`,
        'With a yes you agree to these rules:',
        ...hostRules(notice_days).map((r) => `- ${r}`),
      ].join('\n');
    },
    run: async (_me, g) => {
      await askHost(me.db, {
        visitId: g.newId,
        applicationId: g.host_id,
        what: g.what,
        bins: g.bins,
        large: g.large_things,
        startsAt: g.starts_at,
        rules: true,
        photos: [],
      });
      return { done: true, visit_id: g.newId, page: page(HERE) };
    },
  });

  addTool(server, me, 'move_host_visit', {
    title: 'Change the time of a visit to a host',
    description: 'For a visit that is asked or booked.',
    kind: 'change',
    input: { visit_id: z.uuid(), starts_at },
    run: async (_me, g) => {
      const s = await stayOf(me, (one) => one.visit?.id === g.visit_id);
      await moveHostVisit(me.db, g.visit_id, g.starts_at);
      return `Changed to ${stop(visitWhen(g.starts_at, s.timezone))}`;
    },
  });

  addTool(server, me, 'cancel_host_visit', {
    title: 'Call off a visit to a host',
    description: 'The host is told. Things that are stored there stay there.',
    kind: 'remove',
    input: { visit_id: z.uuid() },
    ask: async (_me, { visit_id }) => {
      const s = await stayOf(me, (one) => one.visit?.id === visit_id);
      return `Call off the visit to ${s.host} of ${visitWhen(s.visit!.starts_at, s.timezone)}?`;
    },
    run: async (_me, { visit_id }) => {
      await cancelHostVisit(me.db, visit_id);
      return 'It is off.';
    },
  });

  addTool(server, me, 'collect_from_host', {
    title: 'Book a time to collect from a host',
    description:
      'For things they store with a host. They show the host a code from the page at the door.',
    kind: 'change',
    input: {
      storage_id: z.uuid(),
      thing_ids: z.array(z.uuid()).min(1).max(500),
      starts_at,
    },
    ask: async (_me, g) => {
      const s = await stayOf(me, (one) => one.id === g.storage_id);
      const things = s.things.filter((t) => g.thing_ids.includes(t.id));
      if (things.length < new Set(g.thing_ids).size)
        throw new Error('Not all of that is with this host. See get_host_storage.');
      return `Collect ${things.map((t) => t.title).join(', ')} from ${s.host} on ${visitWhen(g.starts_at, s.timezone)}?`;
    },
    run: async (_me, g) => {
      await bookHostCollection(me.db, {
        visitId: g.newId,
        stayId: g.storage_id,
        itemIds: g.thing_ids,
        startsAt: g.starts_at,
      });
      return { done: true, visit_id: g.newId, page: page(HERE) };
    },
  });

  addTool(server, me, 'end_host_storage', {
    title: 'End the storage with a host, or take that back',
    description: 'Gives notice. Everything has to be collected before the last day.',
    kind: 'remove',
    input: {
      storage_id: z.uuid(),
      end: z.boolean().describe('False: they take their notice back.'),
    },
    ask: async (_me, g) => {
      const [s, { notice_days }] = await Promise.all([
        stayOf(me, (one) => one.id === g.storage_id),
        getHostStorage(me.db),
      ]);
      return g.end
        ? `Stop storing with ${s.host}? It ends in ${count(notice_days.you, 'day')}. Collect everything before then.`
        : `Keep storing with ${s.host}, and take the notice back?`;
    },
    run: async (_me, g) => {
      await giveHostNotice(me.db, g.storage_id, g.end);
      return g.end ? 'We told the host.' : 'The storage goes on.';
    },
  });
}
