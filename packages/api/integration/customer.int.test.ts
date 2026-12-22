import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMyPhoto,
  bringHome,
  createCustomer,
  getMyBill,
  getMyItem,
  listMyItems,
  photoUrls,
  registerPushToken,
  sellItem,
  sendQueueOp,
  updateMyItem,
  withdrawItem,
} from '../src';
import { API_URL, serviceClient, signedIn } from './setup';

const jpeg = () => new TextEncoder().encode('jpeg').buffer as ArrayBuffer;

describe('customer app actions', () => {
  it('a customer sees only their own things', async () => {
    const maya = await signedIn('maya@storage.test');
    const items = await listMyItems(maya, '00000000-0000-4000-a000-000000000011');
    expect(items.length).toBeGreaterThan(0);
    const owners = await serviceClient()
      .from('items')
      .select('owner_id')
      .in(
        'id',
        items.map((i) => i.id),
      );
    expect(new Set(owners.data!.map((o) => o.owner_id)).size).toBe(1);
    const jordan = await signedIn('jordan@storage.test');
    const jordans = await listMyItems(jordan, '00000000-0000-4000-a000-000000000012');
    // Asking for someone else's things returns nothing.
    expect(await listMyItems(jordan, '00000000-0000-4000-a000-000000000011')).toEqual([]);
    expect(jordans.some((j) => items.some((i) => i.id === j.id))).toBe(false);
  });

  it('name, sell, change price, withdraw, bring home; photos', async () => {
    const staff = await signedIn('staff@storage.test');
    const email = `cust-${Date.now()}@storage.test`;
    const { profile } = await createCustomer(staff, { email, full_name: 'Cust Test' });
    await serviceClient().auth.admin.updateUserById(profile.id, { password: 'password123' });
    const admin = serviceClient();
    const { data: loc } = await admin
      .from('locations')
      .insert({
        parent_id: (
          await admin
            .from('locations')
            .select('id')
            .eq('kind', 'locker')
            .eq('name', 'Locker C')
            .single()
        ).data!.id,
        kind: 'spot',
        name: `O-${Date.now().toString().slice(-6)}`,
      })
      .select()
      .single();
    const code = Array.from(
      { length: 8 },
      () => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 31)],
    ).join('');
    await admin.from('labels').insert({
      code,
      target_type: 'spot',
      target_id: loc!.id,
      assigned_at: new Date().toISOString(),
    });
    const spot = { code };
    const itemId = randomUUID();
    const r = await sendQueueOp(
      staff,
      { kind: 'intake', itemId, containerCode: spot!.code, ownerId: profile.id, size: 'oversized' },
      async () => jpeg(),
    );
    expect(r).toEqual({ ok: true });

    const me = await signedIn(email);
    await expect(sellItem(me, itemId, { listPrice: 5000, floorPrice: 4000 })).rejects.toThrow(
      /name/,
    );
    await updateMyItem(me, itemId, { title: 'Canoe', description: '16 ft' });
    await sellItem(me, itemId, { listPrice: 50000, floorPrice: 40000 });
    expect((await getMyItem(me, itemId)).status).toBe('for_sale');
    await withdrawItem(me, itemId);
    expect((await getMyItem(me, itemId)).status).toBe('stored');

    await addMyPhoto(me, itemId, randomUUID(), jpeg());
    const item = await getMyItem(me, itemId);
    expect(item.photos).toHaveLength(1);
    const urls = await photoUrls(
      me,
      item.photos.map((p) => p.storage_path),
    );
    expect(Object.keys(urls)).toHaveLength(1);

    await bringHome(me, itemId);
    expect((await getMyItem(me, itemId)).status).toBe('return_requested');

    const bill = await getMyBill(me);
    expect(bill.oversized_spots).toBe(1);
    expect(bill.intake).toBe(bill.intake_fee);
  });

  it("a customer cannot add photos to someone else's things", async () => {
    const jordan = await signedIn('jordan@storage.test');
    const { data: kayak } = await serviceClient()
      .from('items')
      .select('id')
      .eq('title', 'Sea kayak')
      .single();
    await expect(addMyPhoto(jordan, kayak!.id, randomUUID(), jpeg())).rejects.toThrow();
  });
});

describe('send-notifications', () => {
  let server: Server;
  const received: unknown[][] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const messages = JSON.parse(body) as unknown[];
        received.push(messages);
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ data: messages.map(() => ({ status: 'ok', id: randomUUID() })) }));
      });
    });
    await new Promise<void>((resolve) => server.listen(55399, '0.0.0.0', resolve));
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("sends queued notifications once, to the owner's phone only", async () => {
    const maya = await signedIn('maya@storage.test');
    const token = `ExponentPushToken[test-${randomUUID()}]`;
    await registerPushToken(maya, token, 'ios');

    const status = JSON.parse(
      execSync('pnpm exec supabase status -o json', {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    ) as { SECRET_KEY: string };
    const call = () =>
      fetch(`${API_URL}/functions/v1/send-notifications`, {
        method: 'POST',
        headers: { authorization: `Bearer ${status.SECRET_KEY}`, apikey: status.SECRET_KEY },
      });

    // Drain what earlier tests and the seed queued, then make one fresh notification.
    for (let i = 0; i < 20; i++) {
      const body = (await (await call()).json()) as { sent: number };
      if (body.sent === 0) break;
    }
    received.length = 0;
    const { data: n } = await serviceClient()
      .from('notifications')
      .insert({
        user_id: '00000000-0000-4000-a000-000000000011',
        kind: 'item_sold',
        title: 'Test sold',
        body: 'Test',
      })
      .select()
      .single();

    const first = (await (await call()).json()) as { sent: number; messages: number };
    expect(first.sent).toBe(1);
    const toMaya = received.flat() as { to: string; title: string }[];
    expect(toMaya.some((m) => m.to === token && m.title === 'Test sold')).toBe(true);

    const again = (await (await call()).json()) as { sent: number };
    expect(again.sent).toBe(0);
    const row = await serviceClient()
      .from('notifications')
      .select('sent_at, devices, error')
      .eq('id', n!.id)
      .single();
    expect(row.data!.sent_at).not.toBeNull();
    expect(row.data!.error).toBeNull();
  });

  it('refuses callers without the service key', async () => {
    const maya = await signedIn('maya@storage.test');
    const { data } = await maya.auth.getSession();
    const res = await fetch(`${API_URL}/functions/v1/send-notifications`, {
      method: 'POST',
      headers: { authorization: `Bearer ${data.session!.access_token}` },
    });
    expect(res.status).toBe(403);
  });
});
