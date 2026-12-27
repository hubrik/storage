import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnthropicStandIn } from './anthropic-stand-in';
import { accept, listedThing, newCustomer } from './customers';
import { API_URL, lastAiUses, PUBLISHABLE_KEY, SECRET_KEY, serviceClient } from './setup';

const claude = new AnthropicStandIn();
const svc = serviceClient();
const turn = (on: boolean) =>
  svc.from('settings').update({ pickup_photo_lists: on }).eq('id', true);
const run = (key = SECRET_KEY) =>
  fetch(`${API_URL}/functions/v1/estimate-values`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
  });

/** The queue is not in the API, and a new thing waits two minutes. */
const sql = (statement: string) =>
  execFileSync('docker', [
    ...'exec supabase_db_storage psql -U postgres -v ON_ERROR_STOP=1 -c'.split(' '),
    statement,
  ]);

describe('estimates for things without a photo', () => {
  let me: Awaited<ReturnType<typeof newCustomer>>;
  beforeAll(async () => {
    await claude.start();
    me = await newCustomer('Esther');
    await accept(me.db);
  });
  afterAll(async () => {
    await turn(false);
    await claude.stop();
  });

  it('prices what has waited long enough, and says nothing about whose it is', async () => {
    const id = await listedThing(me.db, 'Zebra lamp');
    const value = async () =>
      (await me.db.from('items').select('estimated_value').eq('id', id).single()).data
        ?.estimated_value;
    // Only this one is due.
    sql(`update private.estimate_queue set not_before = now() + interval '1 hour';
      update private.estimate_queue set not_before = now() - interval '1 hour' where item_id = '${id}'`);

    expect(await (await run()).json()).toEqual({ priced: 0 });
    await turn(true);
    expect((await run(PUBLISHABLE_KEY)).status).toBe(403);
    expect(claude.asked).toHaveLength(0);

    // A number that is not on the list is left out.
    claude.answer = {
      things: [
        { number: 1, price: 34.6 },
        { number: 7, price: 900 },
      ],
    };
    expect(await (await run()).json()).toEqual({ priced: 1 });
    expect(await value()).toBe(3500);
    expect(claude.asked.at(-1)!.messages[0]!.content).toBe('1. Zebra lamp; size: medium');
    expect(JSON.stringify(claude.asked)).not.toContain('Esther');
    expect(await lastAiUses(1)).toMatchObject([
      { kind: 'price', asked_by: null, owner_id: me.id, cost_usd_micros: 24 },
    ]);

    // Priced, so it is not asked about again.
    expect(await (await run()).json()).toEqual({ priced: 0 });
    expect(claude.asked).toHaveLength(1);
  });

  it('tries again later when there is no answer', async () => {
    const id = await listedThing(me.db, 'Zebra rug');
    const due = `update private.estimate_queue set not_before = now() - interval '1 hour' where item_id = '${id}'`;
    sql(due);
    claude.answer = { things: [{ number: 1, price: 20 }] };
    claude.stopReason = 'refusal';
    expect((await run()).status).toBe(502);
    claude.stopReason = 'end_turn';
    expect(await (await run()).json()).toEqual({ priced: 0 });
    sql(due);
    expect(await (await run()).json()).toEqual({ priced: 1 });
  });
});
