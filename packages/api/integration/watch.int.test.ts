// The Apple Watch app is not TypeScript: these are the plain requests it makes (apps/customer/targets/watch/Api.swift).
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { addOwnPlace, addOwnThings, askWatchToken } from '../src';
import { newCustomer } from './customers';
import { anonClient, API_URL, PUBLISHABLE_KEY, signedIn } from './setup';

async function post(path: string, body: unknown, token?: string) {
  const answer = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      apikey: PUBLISHABLE_KEY,
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await answer.text();
  return { status: answer.status, body: (text ? JSON.parse(text) : null) as never };
}
type Session = { access_token: string; refresh_token: string; user: { id: string } };
type Home = {
  places: { id: string; name: string; whose: string | null }[];
  things: { id: string; place_id: string; out_to: string | null; back_to: string | null }[];
};

const trade = (token_hash: string) => post('/auth/v1/verify', { type: 'magiclink', token_hash });

describe('the Apple Watch app', () => {
  it('gets a session of its own from the phone, once', async () => {
    const { id, db } = await newCustomer('Wanda');
    const token = await askWatchToken(db);
    const first = await trade(token);
    expect(first.status).toBe(200);
    const watch = first.body as Session;
    expect(watch.user.id).toBe(id);
    expect((await trade(token)).status).toBeGreaterThanOrEqual(400);

    // Both go on by themselves: a refresh on one does not end the other.
    const next = await post('/auth/v1/token?grant_type=refresh_token', {
      refresh_token: watch.refresh_token,
    });
    expect(next.status).toBe(200);
    expect((await db.auth.refreshSession()).error).toBeNull();
    const again = await post('/auth/v1/token?grant_type=refresh_token', {
      refresh_token: (next.body as Session).refresh_token,
    });
    expect(again.status).toBe(200);

    // Signing out on the phone signs out the watch.
    await db.auth.signOut();
    const after = await post('/auth/v1/token?grant_type=refresh_token', {
      refresh_token: (again.body as Session).refresh_token,
    });
    expect(after.status).toBe(400);
  });

  it('is not for the team, or for someone signed out', async () => {
    await expect(askWatchToken(await signedIn('admin@storage.test'))).rejects.toThrow();
    await expect(askWatchToken(await signedIn('driver@storage.test'))).rejects.toThrow();
    await expect(askWatchToken(anonClient())).rejects.toThrow('Sign in first');
  });

  it('takes a thing out and puts it back', async () => {
    const { db } = await newCustomer('Willa');
    const [home, garage, shelf, tent] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
    await addOwnPlace(db, { id: garage, kind: 'locker', name: 'Garage', parentId: home });
    await addOwnPlace(db, { id: shelf, kind: 'shelf', name: 'Left shelf', parentId: garage });
    await addOwnThings(db, shelf, [{ id: tent, title: 'Tent', size: 'medium' }]);
    const session = (await trade(await askWatchToken(db))).body as Session;

    const look = async () => {
      const { status, body } = await post('/rest/v1/rpc/watch_home', {}, session.access_token);
      expect(status).toBe(200);
      const seen = body as Home;
      expect(seen.places).toHaveLength(3);
      return seen.things.find((t) => t.id === tent);
    };
    const move = (to: string) =>
      post(
        '/rest/v1/rpc/move_own_thing',
        { p_item_id: tent, p_location_id: to },
        session.access_token,
      );
    expect(await look()).toMatchObject({ place_id: shelf, out_to: home, back_to: null });
    expect((await move(home)).status).toBe(204);
    expect(await look()).toMatchObject({ place_id: home, out_to: null, back_to: shelf });
    expect((await move(shelf)).status).toBe(204);
    expect(await look()).toMatchObject({ place_id: shelf, back_to: null });

    const refused = await move(randomUUID());
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.body).toMatchObject({ message: 'That is not one of your places' });
    const where = await post(
      '/rest/v1/rpc/places_for_things',
      { p_ids: [tent] },
      session.access_token,
    );
    expect((where.body as { id: string }[]).map((p) => p.id).sort()).toEqual(
      [home, garage, shelf].sort(),
    );
  });
});
