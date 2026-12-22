import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { drainQueue, enqueue, type QueueEntry, type QueueOp, type SendResult } from '@storage/core';
import { createCustomer, sendQueueOp } from '../src';
import { serviceClient, signedIn } from './setup';

// A tiny valid JPEG is not needed: storage keeps whatever bytes it is given.
const fakePhoto = async () => new TextEncoder().encode('jpeg-bytes').buffer as ArrayBuffer;

async function freshBinAndShelf() {
  const admin = serviceClient();
  const { data: shelves } = await admin
    .from('locations')
    .select('id, name')
    .eq('kind', 'shelf')
    .in('name', ['B1', 'C1']);
  const from = shelves!.find((s) => s.name === 'B1')!;
  const to = shelves!.find((s) => s.name === 'C1')!;
  const stamp = Date.now().toString().slice(-6);
  const { data: bin, error } = await admin
    .from('locations')
    .insert({ parent_id: from.id, kind: 'bin', name: `Q-${stamp}` })
    .select()
    .single();
  if (error) throw error;
  const code = () =>
    Array.from(
      { length: 8 },
      () => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 31)],
    ).join('');
  const binCode = code();
  await admin.from('labels').insert({
    code: binCode,
    target_type: 'bin',
    target_id: bin.id,
    assigned_at: new Date().toISOString(),
  });
  const { data: shelfLabel } = await admin
    .from('labels')
    .select('code')
    .eq('target_id', to.id)
    .is('retired_at', null)
    .single();
  return { bin, binCode, shelfCode: shelfLabel!.code, toShelfId: to.id };
}

describe('intake through the offline queue', () => {
  it('20 items survive dropped signal with no duplicates and one intake fee each', async () => {
    const staff = await signedIn('staff@storage.test');
    const { profile: customer } = await createCustomer(staff, {
      email: `queue-${Date.now()}@storage.test`,
      full_name: 'Queue Test',
    });
    const { bin, binCode, shelfCode, toShelfId } = await freshBinAndShelf();

    let queue: QueueEntry[] = [];
    const itemIds: string[] = [];
    for (let i = 0; i < 20; i++) {
      const itemId = randomUUID();
      itemIds.push(itemId);
      queue = enqueue(queue, randomUUID(), {
        kind: 'intake',
        itemId,
        containerCode: binCode,
        ownerId: customer.id,
        size: 'small',
        title: `Thing ${i + 1}`,
      });
      queue = enqueue(queue, randomUUID(), {
        kind: 'photo',
        itemId,
        photoId: randomUUID(),
        uri: `file:///${i}.jpg`,
      });
    }
    queue = enqueue(queue, randomUUID(), { kind: 'move_bin', binCode, shelfCode });

    // Every third call the signal drops: sometimes before the server hears it,
    // sometimes after the server did the work but before the phone got the answer.
    let calls = 0;
    const flaky = async (op: QueueOp): Promise<SendResult> => {
      calls += 1;
      if (calls % 3 === 0) return { ok: false, retry: true, error: 'Network request failed' };
      const result = await sendQueueOp(staff, op, fakePhoto);
      if (calls % 3 === 1 && calls > 1 && result.ok)
        return { ok: false, retry: true, error: 'Network request failed' };
      return result;
    };

    for (let round = 0; queue.length > 0 && round < 200; round++) {
      queue = (await drainQueue(queue, flaky)).queue;
      expect(queue.every((e) => !e.failed)).toBe(true);
    }
    expect(queue).toEqual([]);

    const admin = serviceClient();
    const items = await admin
      .from('items')
      .select('id, location_id, status')
      .eq('owner_id', customer.id);
    expect(items.data).toHaveLength(20);
    expect(items.data!.every((i) => i.status === 'stored' && i.location_id === bin.id)).toBe(true);

    const photos = await admin.from('item_photos').select('id').in('item_id', itemIds);
    expect(photos.data).toHaveLength(20);

    const fees = await admin
      .from('ledger_entries')
      .select('id')
      .eq('customer_id', customer.id)
      .eq('type', 'intake');
    expect(fees.data).toHaveLength(20);

    const created = await admin
      .from('scan_events')
      .select('id')
      .in('item_id', itemIds)
      .eq('action', 'created');
    expect(created.data).toHaveLength(20);
    const binMoves = await admin
      .from('scan_events')
      .select('id')
      .eq('subject_location_id', bin.id)
      .eq('action', 'bin_moved');
    expect(binMoves.data).toHaveLength(1);

    const moved = await admin.from('locations').select('parent_id').eq('id', bin.id).single();
    expect(moved.data!.parent_id).toBe(toShelfId);

    const rentals = await admin.from('rentals').select('id').eq('location_id', bin.id);
    expect(rentals.data).toHaveLength(1);
  }, 120_000);

  it('a refused intake is parked for a person, not retried forever', async () => {
    const staff = await signedIn('staff@storage.test');
    const owner = (
      await serviceClient().from('profiles').select('id').eq('email', 'maya@storage.test').single()
    ).data!;
    const result = await sendQueueOp(
      staff,
      {
        kind: 'intake',
        itemId: randomUUID(),
        containerCode: 'ZZZZZZZZ',
        ownerId: owner.id,
        size: 'small',
      },
      fakePhoto,
    );
    expect(result).toMatchObject({ ok: false, retry: false });
  });
});
