import { describe, expect, it } from 'vitest';
import {
  discardEntry,
  drainQueue,
  enqueue,
  queueSummary,
  retryEntry,
  settleQueue,
  type QueueEntry,
  type QueueOp,
  type SendResult,
} from './queue';

const item = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const owner = '33333333-3333-4333-8333-333333333333';
const photo = '44444444-4444-4444-8444-444444444444';

const intake = (itemId: string): QueueOp => ({
  kind: 'intake',
  itemId,
  containerCode: 'B14',
  ownerId: owner,
  size: 'small',
});

function build(): QueueEntry[] {
  let q: QueueEntry[] = [];
  q = enqueue(q, 'a', intake(item));
  q = enqueue(q, 'b', { kind: 'photo', photoId: photo, itemId: item, uri: 'file:///p.jpg' });
  q = enqueue(q, 'c', intake(other));
  q = enqueue(q, 'd', { kind: 'move_bin', binCode: 'B14', shelfCode: 'S1' });
  return q;
}

describe('offline queue', () => {
  it('sends everything in order when there is signal', async () => {
    const seen: string[] = [];
    const report = await drainQueue(build(), async (op) => {
      seen.push(op.kind);
      return { ok: true };
    });
    expect(seen).toEqual(['intake', 'photo', 'intake', 'move_bin']);
    expect(report.queue).toEqual([]);
    expect(report.sent).toBe(4);
  });

  it('stops at the first network failure and keeps the order', async () => {
    let calls = 0;
    const report = await drainQueue(build(), async (): Promise<SendResult> => {
      calls += 1;
      return calls === 2 ? { ok: false, retry: true, error: 'offline' } : { ok: true };
    });
    expect(report.sent).toBe(1);
    expect(report.stoppedBy).toBe('offline');
    expect(report.queue.map((e) => e.id)).toEqual(['b', 'c', 'd']);
    expect(report.queue[0]?.attempts).toBe(1);
  });

  it('parks a refused item and everything after it for that item, but carries on', async () => {
    const report = await drainQueue(build(), async (op) =>
      op.kind === 'intake' && op.itemId === item
        ? { ok: false, retry: false, error: 'Unknown label' }
        : { ok: true },
    );
    expect(report.queue.map((e) => [e.id, e.failed])).toEqual([
      ['a', true],
      ['b', true],
    ]);
    expect(report.sent).toBe(2);
    expect(queueSummary(report.queue)).toEqual({ waiting: 0, failed: 2 });
  });

  it('does not add the same entry twice', () => {
    const q = enqueue(enqueue([], 'a', intake(item)), 'a', intake(item));
    expect(q).toHaveLength(1);
  });

  it('a parked entry can be put back in line', () => {
    const parked = build().map((e) => ({ ...e, failed: true, lastError: 'x' }));
    expect(queueSummary(retryEntry(parked, 'a'))).toEqual({ waiting: 1, failed: 3 });
  });

  it('keeps what a person did while it was sending', () => {
    const all = build();
    const only = (...ids: string[]) => all.filter((e) => ids.includes(e.id));
    const parked = only('a').map((e) => ({ ...e, failed: true }));
    const before = [...parked, ...only('b', 'c')];
    const after = [...parked, ...only('c')]; // b was sent
    // Meanwhile a was removed and d was added.
    expect(settleQueue(before, after, only('b', 'c', 'd')).map((e) => e.id)).toEqual(['c', 'd']);
    // Put back in line while sending: it stays in line.
    expect(settleQueue(before, after, only('a', 'b', 'c'))[0]?.failed).toBe(false);
  });

  it('removing a door scan removes its photo too', () => {
    const scan: QueueOp = { kind: 'door_scan', pickupId: owner, itemId: item, labelCode: 'S1' };
    let q = enqueue([], 'a', scan);
    q = enqueue(q, 'b', { kind: 'photo', photoId: photo, itemId: item, uri: 'file:///p.jpg' });
    q = enqueue(q, 'c', { kind: 'photo', photoId: photo, itemId: other, uri: 'file:///q.jpg' });
    expect(discardEntry(q, 'a').map((e) => e.id)).toEqual(['c']);
    expect(discardEntry(q, 'b').map((e) => e.id)).toEqual(['a', 'c']);
  });

  it('rejects malformed operations', () => {
    expect(() =>
      enqueue([], 'x', { kind: 'intake', itemId: 'nope' } as unknown as QueueOp),
    ).toThrow();
  });
});

describe('door pickups in the queue', () => {
  it('keeps a sign-off behind the scans before it', async () => {
    const pickupId = '30000000-0000-4000-a000-000000000001';
    let q = enqueue([], 'a', {
      kind: 'door_scan',
      pickupId,
      itemId: '20000000-0000-4000-a000-000000000001',
      labelCode: 'PKA22222',
    });
    q = enqueue(q, 'b', { kind: 'sign_off', pickupId, name: 'Maya', count: 1 });
    const sent: string[] = [];
    let online = false;
    const send = async (op: QueueOp): Promise<SendResult> => {
      if (!online) return { ok: false, retry: true, error: 'offline' };
      sent.push(op.kind);
      return { ok: true };
    };
    const first = await drainQueue(q, send);
    expect(first.queue).toHaveLength(2);
    online = true;
    const second = await drainQueue(first.queue, send);
    expect(second.queue).toHaveLength(0);
    expect(sent).toEqual(['door_scan', 'sign_off']);
  });

  it('refuses a sign-off with no count', () => {
    expect(() =>
      enqueue([], 'x', {
        kind: 'sign_off',
        pickupId: '30000000-0000-4000-a000-000000000001',
        name: 'Maya',
        count: 0,
      }),
    ).toThrow();
  });

  it('holds back a step for a thing whose bin was refused', async () => {
    const pickupId = '30000000-0000-4000-a000-000000000001';
    const rope = '20000000-0000-4000-a000-000000000001';
    let q = enqueue([], 'a', {
      kind: 'load_bin',
      loadId: '40000000-0000-4000-a000-000000000001',
      pickupId,
      binCode: 'PKA22222',
      things: [{ id: rope, title: 'Rope', size: 'medium' }],
    });
    q = enqueue(q, 'b', { kind: 'door_scan', pickupId, itemId: rope, labelCode: 'PKA22223' });
    const sent: string[] = [];
    const { queue } = await drainQueue(q, async (op): Promise<SendResult> => {
      sent.push(op.kind);
      return { ok: false, retry: false, error: 'That bin holds things of another customer' };
    });
    expect(sent).toEqual(['load_bin']);
    expect(queue.map((e) => e.failed)).toEqual([true, true]);
  });
});
