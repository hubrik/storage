import 'server-only';
import {
  askSecondLook,
  getMyHosting,
  hostFormSchema,
  hostFormStart,
  hostNeeds,
  pauseHosting,
  saveHostApplication,
  withdrawHostApplication,
  type HostForm,
  type Hosting,
} from '@storage/api';
import { HOST_STATE, hostPriceLines, RIGHTS_TO_USE } from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addTool, page, toCents, type Asker } from './tool';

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
      'Whether they can offer an area or locker at home to store other people’s things for a fee, and how their application stands. Nobody can book a space yet.',
    kind: 'look',
    input: {},
    run: async () => {
      const { can_apply, max_bins, suggested, application: a } = await getMyHosting(me.db);
      return {
        can_apply: can_apply && !a,
        max_bins,
        suggested_prices: hostPriceLines(suggested),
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
