import 'server-only';
import {
  addHostHelper,
  answerHostVisit,
  askSecondLook,
  getHostWork,
  getMyHosting,
  getMyHostMoney,
  helperLine,
  hostFormSchema,
  hostFormStart,
  hostNeeds,
  hostListingSchema,
  pauseHosting,
  removeHostHelper,
  saveHostApplication,
  saveHostListing,
  saveHostTimes,
  withdrawHostApplication,
  type HostForm,
  type Hosting,
} from '@storage/api';
import {
  bringLine,
  formatCents,
  HOST_STATE,
  HOST_WEEK,
  hostEarningStatus,
  hostPriceLines,
  hostPeriod,
  hostShareLine,
  hostVisitLine,
  hoursLines,
  isLive,
  RIGHTS_TO_USE,
  visitWhen,
} from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addTool, page, toCents, type Asker } from './tool';

const DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;
const amount = z.number().min(0).max(500);
const FORM = {
  place_id: z.uuid().optional().describe('An area or shelf of their own: see list_places.'),
  address: z.string().optional(),
  about: z.string().optional().describe('Dry, heated, how it locks, stairs, pets, smoke.'),
  times: z.string().optional().describe('When people can come, such as "Saturdays 9 to 12".'),
  right_to_use: z.enum(RIGHTS_TO_USE).optional(),
  key_holders: z.string().optional().describe('Who else has a key. Empty for nobody.'),
  bins: z.number().int().min(1).optional().describe('How many bins fit.'),
  large_things: z.number().int().min(0).optional().describe('How many large things fit.'),
  bin_price: amount.optional().describe('A month for each bin.'),
  large_price: amount.optional().describe('A month for each large thing.'),
  bin_intake: amount.optional().describe('Once, to take in a packed bin.'),
  thing_intake: amount.optional().describe('Once, to take in another thing.'),
};
type Given = z.infer<z.ZodObject<typeof FORM>>;

/** What they have or our suggestion, with what was asked on top. */
function filled(hosting: Hosting, g: Given): HostForm {
  const was = hostFormStart(hosting);
  const cents = (n: number | undefined, or: number) => (n === undefined ? or : toCents(n));
  return {
    location_id: g.place_id ?? was.location_id,
    address: g.address ?? was.address,
    about: g.about ?? was.about,
    times: g.times ?? was.times,
    right_to_use: g.right_to_use ?? was.right_to_use,
    key_holders: g.key_holders ?? was.key_holders,
    bins_max: g.bins ?? was.bins_max,
    large_max: g.large_things ?? was.large_max,
    bin_price_cents: cents(g.bin_price, was.bin_price_cents),
    large_price_cents: cents(g.large_price, was.large_price_cents),
    bin_intake_cents: cents(g.bin_intake, was.bin_intake_cents),
    thing_intake_cents: cents(g.thing_intake, was.thing_intake_cents),
  };
}

export function hostingTools(server: McpServer, me: Asker) {
  addTool(server, me, 'get_hosting', {
    title: 'Look at hosting',
    description:
      'Whether they can offer an area or locker at home to store other people’s things for a fee, how their application stands, who wants to come, and what they earned. To store their own things with someone else, see get_host_storage.',
    kind: 'look',
    input: {},
    run: async () => {
      const [{ can_apply, max_bins, suggested, application: a }, work, money] = await Promise.all([
        getMyHosting(me.db),
        getHostWork(me.db),
        getMyHostMoney(me.db),
      ]);
      const place = work.find((w) => w.id === a?.id);
      return {
        can_apply: can_apply && !a,
        max_bins,
        suggested_prices: hostPriceLines(suggested),
        our_share: hostShareLine(money.share_bps),
        earned: money.payments.map((p) => ({
          from: p.renter,
          amount: formatCents(p.host_cents),
          rent_for: p.from && p.to ? hostPeriod(p.from, p.to) : null,
          how: hostEarningStatus(p),
        })),
        page: page('/places/host'),
        application: a && {
          state: HOST_STATE[a.state].title,
          why: a.state === 'refused' ? a.reason : a.team_pause_reason,
          place_id: a.location_id,
          place: a.place_name,
          address: a.address,
          about: a.about,
          times: a.times,
          right_to_use: a.right_to_use,
          key_holders: a.key_holders,
          bins: a.bins_max,
          large_things: a.large_max,
          prices: hostPriceLines(a),
          opening_times: hoursLines(a.opening),
          what_people_read: { part_of_town: a.area, about: a.intro },
          people_can_find_it: a.listed,
          visits: (place?.visits ?? [])
            .filter((v) => isLive(v.status))
            .map((v) => ({
              visit_id: v.id,
              who: v.renter,
              how: hostVisitLine(v, place!.timezone),
              brings: v.kind === 'in' ? bringLine(v.bins, v.large) : undefined,
              what: v.what,
              needs_an_answer: v.status === 'asked',
            })),
          in_use: { bins: a.bins_used, large_things: a.large_used },
          helpers: a.helpers.map((h) => ({ id: h.id, name: h.name, how: helperLine(h) })),
          training: a.trained_at ? 'Read.' : 'Not read yet: it is in the STOR.IST Staff app.',
          checks: hostNeeds(a).map((n) => ({ check: n.name, done: n.done, detail: n.detail })),
        },
      };
    },
  });

  addTool(server, me, 'apply_to_host', {
    title: 'Apply to be a host, or change it',
    description:
      'Sends an application to offer one area or locker at home, or changes the one they have. Leave out what stays as it is.',
    kind: 'change',
    input: FORM,
    ask: async (_me, g) => {
      const hosting = await getMyHosting(me.db);
      // Says what is missing before it asks.
      const f = hostFormSchema.parse(filled(hosting, g));
      return [
        hosting.application
          ? 'Change your host application to this?'
          : 'Send this application to be a host? STOR.IST reads it, then checks who you are, your criminal record and that you may use the space, and visits.',
        `Address: ${f.address}. ${f.bins_max} bins and ${f.large_max} large things. ${hostPriceLines(f).join(', ')}.`,
        `About: ${f.about}`,
        `When people can come: ${f.times}`,
        `Others with a key: ${f.key_holders || 'nobody'}`,
      ].join('\n');
    },
    run: async (_me, g) => {
      await saveHostApplication(me.db, filled(await getMyHosting(me.db), g));
      return `Saved. How it stands: ${page('/places/host')}`;
    },
  });

  addTool(server, me, 'set_host_times', {
    title: 'Set when people can come',
    description:
      'The opening times of the space they offer, for the whole week at once. Days left out are closed.',
    kind: 'change',
    input: {
      days: z
        .array(
          z.object({
            day: z.enum(DAYS),
            opens: z.string().describe('On a 24 hour clock, such as "09:00".'),
            closes: z.string().describe('Such as "17:30".'),
          }),
        )
        .max(7),
    },
    run: async (_me, { days }) => {
      const week = days.map(({ day, opens, closes }) => ({
        weekday: HOST_WEEK.find((d) => d.name === day)!.weekday,
        opens,
        closes,
      }));
      if (new Set(week.map((d) => d.weekday)).size < week.length)
        throw new Error('Give each day once.');
      await saveHostTimes(me.db, week);
      return week.length ? `Saved. ${hoursLines(week).join(', ')}.` : 'Saved. Closed all week.';
    },
  });

  addTool(server, me, 'set_host_listing', {
    title: 'Set what people read about their space',
    description:
      'What people who look for a host read, next to the times and prices. Without the address: they get that after a yes.',
    kind: 'change',
    input: {
      part_of_town: z.string().describe('Such as "Uphill, Nelson". No numbers.'),
      about: z.string().describe('A few words about the space.'),
    },
    ask: async (_me, g) => {
      const l = hostListingSchema.parse({ area: g.part_of_town, intro: g.about });
      return `Show this to people who look for a host?\n${l.area}\n${l.intro}`;
    },
    run: async (_me, g) => {
      await saveHostListing(me.db, { area: g.part_of_town, intro: g.about });
      return 'Saved.';
    },
  });

  addTool(server, me, 'answer_host_request', {
    title: 'Answer someone who wants to store with them',
    description:
      'Yes or no to a request in get_hosting. After a yes that person gets the address and comes at that time.',
    kind: 'change',
    input: {
      visit_id: z.uuid(),
      yes: z.boolean(),
      words: z.string().max(1000).optional().describe('With a no: why. The person reads it.'),
    },
    ask: async (_me, g) => {
      const place = (await getHostWork(me.db)).find((w) =>
        w.visits.some((v) => v.id === g.visit_id),
      );
      const v = place?.visits.find((one) => one.id === g.visit_id && one.status === 'asked');
      if (!place || !v) throw new Error('There is no such request to answer. See get_hosting.');
      const who = `${v.renter}, with ${bringLine(v.bins, v.large)} on ${visitWhen(v.starts_at, place.timezone)}`;
      return g.yes
        ? `Say yes to ${who}? They wrote: "${v.what}". They get your address.`
        : `Say no to ${who}?${g.words ? ` They read: "${g.words}".` : ''}`;
    },
    run: async (_me, g) => {
      await answerHostVisit(me.db, g.visit_id, g.yes, g.words);
      return g.yes ? 'They can come. They got the address.' : 'We told them.';
    },
  });

  addTool(server, me, 'add_host_helper', {
    title: 'Add a helper to their hosting',
    description:
      'Someone who takes things in with them. STOR.IST checks their ID and criminal record before they can start.',
    kind: 'change',
    input: { name: z.string(), email: z.string() },
    ask: async (_me, { name, email }) =>
      `Add ${name} (${email}) as a helper? We contact them to check their ID and criminal record.`,
    run: async (_me, helper) => {
      await addHostHelper(me.db, helper);
      return 'Added. We check them first.';
    },
  });

  addTool(server, me, 'remove_host_helper', {
    title: 'Remove a helper',
    description:
      'They can no longer take things in or see what is stored. See get_hosting for ids.',
    kind: 'remove',
    input: { helper_id: z.uuid() },
    ask: async (_me, { helper_id }) => {
      const { application: a } = await getMyHosting(me.db);
      const helper = a?.helpers.find((h) => h.id === helper_id);
      if (!helper) throw new Error('They have no such helper.');
      return `Remove ${helper.name} as a helper?`;
    },
    run: async (_me, { helper_id }) => {
      await removeHostHelper(me.db, helper_id);
      return 'Removed.';
    },
  });

  addTool(server, me, 'ask_host_second_look', {
    title: 'Ask to look at a refusal again',
    description:
      'After we refused their host application: asks us to look again, with what changed.',
    kind: 'change',
    input: { note: z.string().min(3).max(2000) },
    run: async (_me, { note }) => {
      await askSecondLook(me.db, note);
      return 'Sent. We look at it again.';
    },
  });

  addTool(server, me, 'pause_hosting', {
    title: 'Take a break from hosting',
    description: 'For an approved host: nobody can book their space while it is paused.',
    kind: 'change',
    input: { paused: z.boolean() },
    run: async (_me, { paused }) => {
      await pauseHosting(me.db, paused);
      return paused ? 'They are taking a break.' : 'They are back.';
    },
  });

  addTool(server, me, 'stop_hosting', {
    title: 'Withdraw the application, or stop being a host',
    description: 'Takes back their host application, also when it was approved.',
    kind: 'remove',
    input: {},
    ask: async () => {
      const { application: a } = await getMyHosting(me.db);
      if (!a) throw new Error('They have not applied to be a host.');
      return `Stop offering ${a.place_name}? To host later you apply again, and everything is checked again.`;
    },
    run: async () => {
      await withdrawHostApplication(me.db);
      return 'Done.';
    },
  });
}
