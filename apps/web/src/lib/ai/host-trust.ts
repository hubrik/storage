import 'server-only';
import {
  addToHostClaim,
  askHostStop,
  askUsToCollect,
  blockHostPerson,
  getMyHostTrust,
  openHostClaim,
  reportHostPerson,
  reviewHostStay,
  withdrawHostClaim,
  type HostClaim,
  type TrustStay,
} from '@storage/api';
import {
  askedLine,
  claimWriter,
  formatCents,
  HOST_CLAIM_KIND,
  HOST_CLAIM_KINDS,
  HOST_CLAIM_WORDS,
  HOST_REVIEW_WORDS,
  hostClaimStatus,
  starWords,
} from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addTool, page, type Asker } from './tool';

const HERE = '/transfer/host/problems';

async function stayOf(me: Asker, id: string): Promise<TrustStay> {
  const stay = (await getMyHostTrust(me.db)).stays.find((s) => s.id === id);
  if (!stay) throw new Error('They store nothing like that. See get_host_problems.');
  return stay;
}
async function claimOf(me: Asker, id: string): Promise<HostClaim> {
  const claim = (await getMyHostTrust(me.db)).claims.find((c) => c.id === id);
  if (!claim) throw new Error('There is no such problem. See get_host_problems.');
  return claim;
}
const claimWords = z.string().min(3).max(2000);

/** What went wrong with a host or someone who stores, reviews and reports. */
export function hostTrustTools(server: McpServer, me: Asker) {
  addTool(server, me, 'get_host_problems', {
    title: 'Look at problems and reviews with hosts',
    description:
      'For storing with a host, and for hosting: what went wrong and how it stands, who they can review or report, and the reviews. Photos are on the page.',
    kind: 'look',
    input: {},
    run: async () => {
      const { claim_days, claims, stays } = await getMyHostTrust(me.db);
      return {
        page: page(HERE),
        days_to_report_after_collecting: claim_days,
        problems: claims.map((c) => ({
          problem_id: c.id,
          what: HOST_CLAIM_KIND[c.kind],
          told_by: c.mine ? 'them' : c.other,
          with: c.other,
          practice: c.practice,
          about: c.items,
          how: hostClaimStatus(c),
          open: c.status === 'open',
          asked_for: askedLine(c.asks_cents),
          our_answer: c.closing_words,
          written: c.notes.map((n) => ({
            by: n.side === c.you ? 'them' : claimWriter(n.side, c.you, c.other),
            words: n.words,
            photos: n.photos.length,
          })),
        })),
        people: stays.map((s) => ({
          storage_id: s.id,
          name: s.other,
          they_are_the: s.you === 'host' ? 'host' : 'one who stores',
          practice: s.practice,
          ended: s.ended,
          can_report_a_problem: s.can_claim,
          can_review: s.can_review,
          blocked: s.blocked,
          their_own_review: s.review,
          review_of_them: s.their_review,
          things: s.things,
        })),
      };
    },
  });

  addTool(server, me, 'report_host_problem', {
    title: 'Tell STOR.IST that something is damaged or missing',
    description: `For things at a host, or for a host’s own space. ${HOST_CLAIM_WORDS} They add photos on the page.`,
    kind: 'change',
    input: {
      storage_id: z.uuid().describe('From get_host_problems.'),
      kind: z.enum(HOST_CLAIM_KINDS).describe('space: only for a host, whose space is damaged.'),
      thing_ids: z.array(z.uuid()).max(500).describe('Needed when damaged or missing.'),
      what_happened: claimWords.describe('The other one reads it too.'),
      asks_dollars: z.number().min(0).max(100_000).optional().describe('Only STOR.IST reads it.'),
    },
    ask: async (_me, g) => {
      const s = await stayOf(me, g.storage_id);
      const things = s.things.filter((t) => g.thing_ids.includes(t.id)).map((t) => t.title);
      return [
        `Tell STOR.IST: ${HOST_CLAIM_KIND[g.kind]}${things.length > 0 ? ` (${things.join(', ')})` : ''}, with ${s.other}?`,
        `${s.other} reads this too: "${g.what_happened}"`,
        g.asks_dollars === undefined
          ? 'You ask for no amount.'
          : `You ask for ${formatCents(Math.round(g.asks_dollars * 100))}. Only STOR.IST reads that.`,
        HOST_CLAIM_WORDS,
      ].join('\n');
    },
    run: async (_me, g) => {
      await openHostClaim(me.db, {
        claimId: g.newId,
        stayId: g.storage_id,
        kind: g.kind,
        itemIds: g.thing_ids,
        words: g.what_happened,
        photos: [],
        asksCents: g.asks_dollars === undefined ? null : Math.round(g.asks_dollars * 100),
      });
      return { done: true, problem_id: g.newId, add_photos_at: page(HERE) };
    },
  });

  addTool(server, me, 'add_to_host_problem', {
    title: 'Write more about a problem with a host',
    description: 'The other one and STOR.IST read it.',
    kind: 'change',
    input: { problem_id: z.uuid(), words: claimWords },
    ask: async (_me, g) => {
      const c = await claimOf(me, g.problem_id);
      return `Send this to ${c.other} and STOR.IST? "${g.words}"`;
    },
    run: async (_me, g) => {
      await addToHostClaim(me.db, {
        noteId: g.newId,
        claimId: g.problem_id,
        words: g.words,
        photos: [],
      });
      return 'Added.';
    },
  });

  addTool(server, me, 'withdraw_host_problem', {
    title: 'Take back a problem they told STOR.IST about',
    description: 'We stop looking at it. Only for one that they told us about.',
    kind: 'remove',
    input: { problem_id: z.uuid() },
    ask: async (_me, g) => {
      const c = await claimOf(me, g.problem_id);
      return `Take back "${HOST_CLAIM_KIND[c.kind]}" with ${c.other}? We stop looking at it.`;
    },
    run: async (_me, g) => {
      await withdrawHostClaim(me.db, g.problem_id);
      return 'Taken back.';
    },
  });

  addTool(server, me, 'review_host_stay', {
    title: 'Review a host, or someone who stores with them',
    description: `1 to 5 stars and a few words. ${HOST_REVIEW_WORDS}`,
    kind: 'change',
    input: {
      storage_id: z.uuid().describe('From get_host_problems.'),
      stars: z.number().int().min(1).max(5),
      words: z.string().max(1000).optional(),
    },
    ask: async (_me, g) => {
      const s = await stayOf(me, g.storage_id);
      return `Give ${s.other} ${starWords(g.stars)}${g.words ? `, with "${g.words}"` : ''}? ${HOST_REVIEW_WORDS}`;
    },
    run: async (_me, g) => {
      await reviewHostStay(me.db, { stayId: g.storage_id, stars: g.stars, words: g.words });
      return 'Saved.';
    },
  });

  addTool(server, me, 'report_host_person', {
    title: 'Report a host, or someone who stores with them',
    description: 'For something that is not okay. Only STOR.IST reads it.',
    kind: 'change',
    input: { storage_id: z.uuid(), what_happened: claimWords },
    ask: async (_me, g) => {
      const s = await stayOf(me, g.storage_id);
      return `Report ${s.other} to STOR.IST? We read: "${g.what_happened}"`;
    },
    run: async (_me, g) => {
      await reportHostPerson(me.db, {
        reportId: g.newId,
        stayId: g.storage_id,
        words: g.what_happened,
      });
      return 'We read it, and contact them when we need more.';
    },
  });

  addTool(server, me, 'block_host_person', {
    title: 'Block a host or someone who stores, or stop that',
    description:
      'They cannot book each other any more. What is stored now stays, and can be collected.',
    kind: 'change',
    input: { storage_id: z.uuid(), block: z.boolean() },
    ask: async (_me, g) => {
      const s = await stayOf(me, g.storage_id);
      return g.block
        ? `Block ${s.other}? You cannot book each other any more. What is stored now stays.`
        : `Stop blocking ${s.other}?`;
    },
    run: async (_me, g) => {
      await blockHostPerson(me.db, g.storage_id, g.block);
      return g.block ? 'Blocked.' : 'Not blocked any more.';
    },
  });

  addTool(server, me, 'ask_to_collect_from_host', {
    title: 'Ask STOR.IST to collect from a host who has to stop',
    description:
      'Only while everything has to leave a host’s space, when this person cannot come themselves.',
    kind: 'change',
    input: { storage_id: z.uuid() },
    ask: async (_me, g) => {
      const s = await stayOf(me, g.storage_id);
      return `Ask STOR.IST to collect everything you have with ${s.other}?`;
    },
    run: async (_me, g) => {
      await askUsToCollect(me.db, g.storage_id);
      return 'We collect it, and tell them when we have it.';
    },
  });

  addTool(server, me, 'stop_hosting_at_once', {
    title: 'Tell STOR.IST that they have to stop hosting at once',
    description:
      'Only for a host in an emergency, such as a flood or illness, with things of others in their space.',
    kind: 'remove',
    input: { what_happened: z.string().min(3).max(1000) },
    ask: async (_me, g) =>
      `Tell STOR.IST that you have to stop at once: "${g.what_happened}"? We call you, and everything leaves your space.`,
    run: async (_me, g) => {
      await askHostStop(me.db, g.what_happened);
      return 'We know now, and contact them as soon as we can.';
    },
  });
}
