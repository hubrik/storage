import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMyPhoto,
  closeSort,
  getSorting,
  listMyItems,
  setItemCategory,
  sortMyThings,
  sortNews,
} from '../src';
import { AnthropicStandIn } from './anthropic-stand-in';
import { accept, listedThing, newCustomer } from './customers';
import { API_URL, lastAiUses, PUBLISHABLE_KEY, SECRET_KEY, serviceClient } from './setup';

const claude = new AnthropicStandIn();
const svc = serviceClient();
const turn = (on: boolean) =>
  svc.from('settings').update({ pickup_photo_lists: on }).eq('id', true);
const run = (key = SECRET_KEY) =>
  fetch(`${API_URL}/functions/v1/sort-things`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
  });

/** The queue is not in the API, and a new thing waits two minutes. */
const sql = (statement: string) =>
  execFileSync('docker', [
    ...'exec supabase_db_storage psql -U postgres -v ON_ERROR_STOP=1 -c'.split(' '),
    statement,
  ]);

const place = (category: string, kind: string | null = null) => ({ category, kind });

describe('sorting things into categories', () => {
  let me: Awaited<ReturnType<typeof newCustomer>>;
  const ids: Record<'rope' | 'pouch' | 'chain', string> = { rope: '', pouch: '', chain: '' };
  /** Of the test's own things: is it theirs, and where is it. */
  const mine = async () => {
    const items = await listMyItems(me.db, me.id);
    const find = (id: string) => {
      const { category, kind, sort_guesses } = items.find((i) => i.id === id)!;
      return { category, kind, sort_guesses };
    };
    return { items, rope: find(ids.rope), pouch: find(ids.pouch), chain: find(ids.chain) };
  };
  /** Only these are due, so that the seed's things are left alone. */
  const due = () =>
    sql(`update private.sort_queue set not_before = now() + interval '1 hour';
      update private.sort_queue q set not_before = now() - interval '1 hour'
      from public.items i where i.id = q.item_id and i.owner_id = '${me.id}'`);

  beforeAll(async () => {
    await claude.start();
    me = await newCustomer('Sorina');
    await accept(me.db);
    ids.rope = await listedThing(me.db, 'Zebra climbing rope');
    ids.pouch = await listedThing(me.db, 'Zebra fabric pouch');
    ids.chain = await listedThing(me.db, 'Zebra metal chain');
    await addMyPhoto(me.db, ids.pouch, randomUUID(), new TextEncoder().encode('pouch').buffer);
  });
  afterAll(async () => {
    await turn(false);
    await claude.stop();
  });

  it('sorts by name, looks at the photo when unsure, and asks a person when still unsure', async () => {
    due();
    expect(await (await run()).json()).toEqual({ sorted: 0 });
    await turn(true);
    expect((await run(PUBLISHABLE_KEY)).status).toBe(403);
    expect(claude.asked).toHaveLength(0);

    // Whichever order they are in on the list.
    claude.reply = (asked) => {
      const text = JSON.stringify(asked.messages[0]!.content);
      const number = (name: string) => Number(new RegExp(`(\\d+)\\. ${name}`).exec(text)?.[1] ?? 0);
      const photo = text.includes('"image"');
      return {
        things: [
          {
            number: number('Zebra climbing rope'),
            best: place('outdoors', 'climbing'),
            second: null,
            sure: true,
          },
          {
            number: number('Zebra fabric pouch'),
            best: place('clothing'),
            // Not a kind of that category, so only the category counts.
            second: place('home', 'climbing'),
            sure: photo,
          },
          {
            number: number('Zebra metal chain'),
            best: place('tools'),
            second: place('bikes'),
            sure: false,
          },
        ].filter((t) => t.number > 0),
      };
    };
    expect(await (await run()).json()).toEqual({ sorted: 2 });

    const now = await mine();
    expect(now.rope).toEqual({ category: 'outdoors', kind: 'climbing', sort_guesses: null });
    expect(now.pouch).toMatchObject({ category: 'clothing', sort_guesses: null });
    expect(now.chain).toEqual({
      category: null,
      kind: null,
      sort_guesses: [place('tools'), place('bikes')],
    });
    // The names first, and then one photo.
    expect(claude.asked).toHaveLength(2);
    expect(JSON.stringify(claude.asked[0])).not.toContain('"image"');
    expect(JSON.stringify(claude.asked[1])).toContain('"image"');
    expect(JSON.stringify(claude.asked)).not.toContain('Sorina');
    const use = { kind: 'sorting', asked_by: null, owner_id: me.id };
    expect(await lastAiUses(2)).toMatchObject([use, use]);
  });

  it('is taken back in one go, except what a person chose', async () => {
    await setItemCategory(me.db, ids.pouch, 'papers', 'photos');
    const sorting = await getSorting(me.db, me.id);
    expect(sorting).toMatchObject({ on: true, waiting: 0 });
    const news = sortNews(sorting, (await mine()).items);
    expect(news.toCheck.map((i) => i.id)).toEqual([ids.chain]);
    expect(news.sorted.map((i) => i.id)).toEqual([ids.rope]);

    expect(await closeSort(me.db, sorting.sort_id!, true)).toBe(1);
    const now = await mine();
    expect(now.rope.category).toBeNull();
    expect(now.pouch).toMatchObject({ category: 'papers', kind: 'photos' });
  });

  it('is asked for again, and learns from what they chose', async () => {
    const asked = claude.asked.length;
    expect(await sortMyThings(me.db, me.id)).toBe(1);
    due();
    claude.stopReason = 'refusal';
    expect((await run()).status).toBe(502);
    claude.stopReason = 'end_turn';
    due();
    expect(await (await run()).json()).toEqual({ sorted: 1 });
    expect((await mine()).rope.kind).toBe('climbing');
    expect(JSON.stringify(claude.asked.slice(asked))).toContain(
      'Zebra fabric pouch: papers, photos',
    );
  });
});
