import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  answerTeamInvitation,
  changeTeamMember,
  inviteToTeam,
  listMyTeam,
  listTeamsIAmOn,
  setAiAllowed,
  setUnlimitedAi,
  suggestDetails,
} from '../src';
import { AnthropicStandIn } from './anthropic-stand-in';
import { accept, addPhoto, listedThing, newCustomer } from './customers';
import { lastAiUses, serviceClient, signedIn } from './setup';

const claude = new AnthropicStandIn();
const LAMP = {
  recognized: true,
  name: 'Brass table lamp',
  notes: 'Brass lamp with a green shade.',
  price: { low: 40, ask: 60 },
  replacement: 149.99,
  category: 'home',
  brand: ' Acme ',
  model: null,
  maybe_brand: 'Other',
  maybe_model: ' Banker 200 ',
  color: ' Brass and green ',
  condition: 'good',
  marks: 'Small dent in the base.',
};

let me: Awaited<ReturnType<typeof newCustomer>>;

async function thing(photos: { kind: 'intake' | 'door_verification'; bytes: string }[]) {
  const id = await listedThing(me.db, 'Lamp');
  for (const p of photos) await addPhoto(id, p.kind, p.bytes);
  return id;
}
const turn = (on: boolean) =>
  serviceClient().from('settings').update({ photo_suggestions: on }).eq('id', true);

describe('suggestions from photos', () => {
  beforeAll(async () => {
    await claude.start();
    await turn(true);
    me = await newCustomer('Sue');
    await accept(me.db);
  });
  afterAll(async () => {
    await turn(false);
    await claude.stop();
  });

  it('suggests a name, notes and price, and leaves the door photo out when there is another', async () => {
    const id = await thing([
      { kind: 'intake', bytes: 'lamp' },
      { kind: 'door_verification', bytes: 'front door' },
    ]);
    claude.answer = LAMP;
    expect(await suggestDetails(me.db, id)).toEqual({
      title: LAMP.name,
      description: LAMP.notes,
      price: { low: 4000, ask: 6000 },
      replacement: 15000,
      category: { slug: 'home', name: 'Home and decor' },
      brand: 'Acme',
      model: null,
      // A brand that was read leaves no room for a guess at it.
      maybe_brand: null,
      maybe_model: 'Banker 200',
      color: 'Brass and green',
      condition: 'good',
      marks: 'Small dent in the base.',
    });
    const images = claude.asked.at(-1)!.messages[0]!.content.filter((c) => c.type === 'image');
    expect(images.map((i) => Buffer.from(i.source!.data, 'base64').toString())).toEqual(['lamp']);
    // A category we do not have is left out.
    claude.answer = {
      ...LAMP,
      category: 'lamps',
      brand: null,
      color: ' ',
      condition: null,
      marks: null,
      replacement: 0,
    };
    expect(await suggestDetails(me.db, id)).toMatchObject({
      category: null,
      brand: null,
      color: null,
      condition: null,
      marks: null,
      replacement: null,
    });
    // Nothing is saved until the customer uses it.
    const { data } = await serviceClient().from('items').select('title').eq('id', id).single();
    expect(data!.title).toBe('Lamp');
  });

  it('uses the photo from the door when it is the only one', async () => {
    const id = await thing([{ kind: 'door_verification', bytes: 'lamp at the door' }]);
    claude.answer = LAMP;
    expect(await suggestDetails(me.db, id)).toMatchObject({ title: LAMP.name });
    const images = claude.asked.at(-1)!.messages[0]!.content.filter((c) => c.type === 'image');
    expect(images.map((i) => Buffer.from(i.source!.data, 'base64').toString())).toEqual([
      'lamp at the door',
    ]);
  });

  it('says so when it cannot tell, or the answer cannot be used', async () => {
    const id = await thing([{ kind: 'intake', bytes: 'blur' }]);
    claude.answer = { ...LAMP, recognized: false };
    await expect(suggestDetails(me.db, id)).rejects.toThrow('could not tell');
    claude.answer = LAMP;
    claude.stopReason = 'refusal';
    await expect(suggestDetails(me.db, id)).rejects.toThrow('could not tell');
    claude.stopReason = 'end_turn';
    try {
      claude.refuse = {
        status: 400,
        type: 'invalid_request_error',
        message: 'You have reached your specified workspace API usage limits.',
      };
      await expect(suggestDetails(me.db, id)).rejects.toThrow('AI help is paused for now');
    } finally {
      claude.refuse = undefined;
    }
  });

  it("asks for a photo first, and refuses other people's things and when it is off", async () => {
    const before = claude.asked.length;
    await expect(suggestDetails(me.db, await thing([]))).rejects.toThrow('Add a photo first');
    const id = await thing([{ kind: 'intake', bytes: 'lamp' }]);
    await expect(suggestDetails(await signedIn('jordan@storage.test'), id)).rejects.toThrow(
      'not one of your things',
    );
    await turn(false);
    await expect(suggestDetails(me.db, id)).rejects.toThrow('switched off');
    await turn(true);
    expect(claude.asked).toHaveLength(before);
  });

  it('stops at the daily limit, except for someone without one', async () => {
    const id = await thing([{ kind: 'intake', bytes: 'lamp' }]);
    claude.answer = LAMP;
    const svc = serviceClient();
    const limit = (n: number) =>
      svc.from('settings').update({ ai_suggestions_per_day: n }).eq('id', true);
    await limit(1);
    try {
      await suggestDetails(me.db, id).catch(() => undefined);
      await expect(suggestDetails(me.db, id)).rejects.toThrow('all the suggestions for today');
      const { data } = await me.db.auth.getUser();
      const free = await setUnlimitedAi(await signedIn('admin@storage.test'), data.user!.id, true);
      expect(free).toBeUndefined();
      expect(await suggestDetails(me.db, id)).toMatchObject({ title: LAMP.name });
    } finally {
      await limit(100);
    }
  });

  it('writes down who asked, whose thing it was and what it cost, also without an answer', async () => {
    const id = await thing([{ kind: 'intake', bytes: 'lamp' }]);
    const last = async () => (await lastAiUses(1))[0];
    const mine = { kind: 'suggestion', asked_by: me.id, owner_id: me.id, model: 'claude-opus-5-6' };
    try {
      claude.answer = LAMP;
      claude.usage = { input_tokens: 5000, output_tokens: 500 };
      await suggestDetails(me.db, id);
      expect(await last()).toEqual({
        ...mine,
        input_tokens: 5000,
        output_tokens: 500,
        cost_usd_micros: 30_000,
      });

      // An answer that cannot be read is paid for too.
      claude.answer = 'not a suggestion';
      claude.usage = { input_tokens: 5000, output_tokens: 400 };
      await expect(suggestDetails(me.db, id)).rejects.toThrow('No suggestion this time');
      expect(await last()).toMatchObject({ ...mine, cost_usd_micros: 28_000 });

      // Declined halfway by one model, and answered by another at its own price.
      claude.answer = LAMP;
      claude.usage = {
        input_tokens: 1000,
        output_tokens: 100,
        iterations: [
          { type: 'message', model: 'claude-opus-5-6', input_tokens: 1000, output_tokens: 10 },
          {
            type: 'fallback_message',
            model: 'claude-opus-4-8',
            input_tokens: 1000,
            output_tokens: 100,
          },
        ],
      };
      await suggestDetails(me.db, id);
      expect(await last()).toMatchObject({ ...mine, cost_usd_micros: 4200 + 7500 });

      // A price we do not know is left out rather than guessed, and the answer still comes.
      claude.usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 5 };
      expect(await suggestDetails(me.db, id)).toMatchObject({ title: LAMP.name });
      expect(await last()).toMatchObject({ ...mine, cost_usd_micros: null });
    } finally {
      claude.usage = { input_tokens: 1, output_tokens: 1 };
    }
  });

  it('works for someone who manages the things, not for someone who may only look', async () => {
    const id = await thing([{ kind: 'intake', bytes: 'lamp' }]);
    claude.answer = LAMP;
    const helper = await newCustomer('Hal');
    await expect(suggestDetails(helper.db, id)).rejects.toThrow('not one of your things');
    await inviteToTeam(me.db, helper.email, { role: 'view', spaceIds: null });
    const [invitation] = await listTeamsIAmOn(helper.db);
    await answerTeamInvitation(helper.db, invitation!.id, true);
    await expect(suggestDetails(helper.db, id)).rejects.toThrow('not one of your things');
    const [member] = await listMyTeam(me.db);
    await changeTeamMember(me.db, member!.id, { role: 'manage', spaceIds: null });
    expect(await suggestDetails(helper.db, id)).toMatchObject({ title: LAMP.name });
    expect(await lastAiUses(1)).toMatchObject([{ asked_by: helper.id, owner_id: me.id }]);
  });

  it('asks first: nothing goes without a yes from the owner and from who asks', async () => {
    const id = await thing([{ kind: 'intake', bytes: 'lamp' }]);
    const before = claude.asked.length;
    const helper = await newCustomer('Nora');
    await inviteToTeam(me.db, helper.email, { role: 'manage', spaceIds: null });
    const [invitation] = await listTeamsIAmOn(helper.db);
    await answerTeamInvitation(helper.db, invitation!.id, true);
    try {
      await serviceClient().from('profiles').update({ ai_allowed: null }).eq('id', me.id);
      await expect(suggestDetails(me.db, id)).rejects.toThrow('AI is off');
      await expect(suggestDetails(helper.db, id)).rejects.toThrow('The owner has not turned AI on');
      await setAiAllowed(me.db, true);
      await setAiAllowed(helper.db, false);
      await expect(suggestDetails(helper.db, id)).rejects.toThrow('AI is off');
      expect(claude.asked).toHaveLength(before);
    } finally {
      await setAiAllowed(me.db, true);
    }
    claude.answer = LAMP;
    expect(await suggestDetails(me.db, id)).toMatchObject({ title: LAMP.name });
  });
});
