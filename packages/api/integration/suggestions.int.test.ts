import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { suggestDetails } from '../src';
import { AnthropicStandIn } from './anthropic-stand-in';
import { serviceClient, signedIn } from './setup';

const claude = new AnthropicStandIn();
const MAYA = '00000000-0000-4000-a000-000000000011';
const LAMP = {
  recognized: true,
  name: 'Brass table lamp',
  notes: 'Brass lamp with a green shade. Small dent in the base.',
  price: { low: 40, ask: 60 },
};

async function thing(photos: { kind: 'intake' | 'door_verification'; bytes: string }[]) {
  const svc = serviceClient();
  const id = randomUUID();
  const made = await svc.from('items').insert({ id, owner_id: MAYA, status: 'expected' });
  expect(made.error).toBeNull();
  for (const p of photos) {
    const path = `${id}/${randomUUID()}.jpg`;
    const up = await svc.storage
      .from('item-photos')
      .upload(path, new TextEncoder().encode(p.bytes), { contentType: 'image/jpeg' });
    expect(up.error).toBeNull();
    await svc.from('item_photos').insert({ item_id: id, storage_path: path, kind: p.kind });
  }
  return id;
}
const turn = (on: boolean) =>
  serviceClient().from('settings').update({ photo_suggestions: on }).eq('id', true);

describe('suggestions from photos', () => {
  beforeAll(async () => {
    await claude.start();
    await turn(true);
  });
  afterAll(async () => {
    await turn(false);
    await claude.stop();
  });

  it('suggests a name, notes and price, and never sends a door photo', async () => {
    const id = await thing([
      { kind: 'intake', bytes: 'lamp' },
      { kind: 'door_verification', bytes: 'front door' },
    ]);
    claude.answer = LAMP;
    expect(await suggestDetails(await signedIn('maya@storage.test'), id)).toEqual({
      title: LAMP.name,
      description: LAMP.notes,
      price: { low: 4000, ask: 6000 },
    });
    const images = claude.asked.at(-1)!.messages[0]!.content.filter((c) => c.type === 'image');
    expect(images.map((i) => Buffer.from(i.source!.data, 'base64').toString())).toEqual(['lamp']);
    // Nothing is saved until the customer uses it.
    const { data } = await serviceClient().from('items').select('title').eq('id', id).single();
    expect(data!.title).toBeNull();
  });

  it('says so when it cannot tell, or the answer cannot be used', async () => {
    const maya = await signedIn('maya@storage.test');
    const id = await thing([{ kind: 'intake', bytes: 'blur' }]);
    claude.answer = { ...LAMP, recognized: false };
    await expect(suggestDetails(maya, id)).rejects.toThrow('could not tell');
    claude.answer = LAMP;
    claude.stopReason = 'refusal';
    await expect(suggestDetails(maya, id)).rejects.toThrow('could not tell');
    claude.stopReason = 'end_turn';
  });

  it("asks for a photo first, and refuses other people's things and when it is off", async () => {
    const maya = await signedIn('maya@storage.test');
    const before = claude.asked.length;
    await expect(suggestDetails(maya, await thing([]))).rejects.toThrow('Add a photo first');
    const id = await thing([{ kind: 'intake', bytes: 'lamp' }]);
    await expect(suggestDetails(await signedIn('jordan@storage.test'), id)).rejects.toThrow(
      'not one of your things',
    );
    await turn(false);
    await expect(suggestDetails(maya, id)).rejects.toThrow('switched off');
    await turn(true);
    expect(claude.asked).toHaveLength(before);
  });
});
