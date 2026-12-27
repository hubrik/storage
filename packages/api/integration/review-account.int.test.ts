// The account for Apple's reviewers: a fixed code, sample things, and no way into other accounts.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REVIEW_EMAIL, listOwnPlaces, sendEmailCode, verifyEmailCode } from '../src';
import { anonClient, API_URL, PUBLISHABLE_KEY, serviceClient } from './setup';

const CODE = '482615';
const script = fileURLToPath(new URL('../../../scripts/review-account.mjs', import.meta.url));
const fill = () =>
  execFileSync(process.execPath, [script, API_URL, PUBLISHABLE_KEY], {
    encoding: 'utf8',
    env: { ...process.env, REVIEW_CODE: CODE },
  });

describe('the account for Apple’s reviewers', () => {
  let id: string;

  /** Softly, as the app deletes an account: one that owns things cannot be deleted for good. */
  async function remove() {
    const { data } = await serviceClient()
      .from('profiles')
      .select('id')
      .eq('email', REVIEW_EMAIL)
      .maybeSingle();
    if (!data) return;
    const { error } = await serviceClient().auth.admin.deleteUser(data.id, true);
    if (error) throw error;
    await serviceClient()
      .from('profiles')
      .update({ email: null, deleted_at: new Date().toISOString() })
      .eq('id', data.id);
    // The things stay behind, and other tests look for theirs by name.
    const renamed = await serviceClient()
      .from('items')
      .update({ title: 'From the review account' })
      .eq('owner_id', data.id);
    if (renamed.error) throw renamed.error;
  }

  beforeAll(async () => {
    await remove();
    const { data, error } = await serviceClient().auth.admin.createUser({
      email: REVIEW_EMAIL,
      password: CODE,
      email_confirm: true,
    });
    if (error) throw error;
    id = data.user.id;
  });
  afterAll(remove);

  it('signs in with the fixed code, and only with that', async () => {
    const db = anonClient();
    await sendEmailCode(db, 'Review@stor.ist');
    await expect(verifyEmailCode(db, REVIEW_EMAIL, '000000')).rejects.toThrow();
    const session = await verifyEmailCode(db, 'Review@stor.ist', CODE);
    expect(session?.user.id).toBe(id);
  });

  it('is filled once, inside the free plan', async () => {
    expect(fill()).toContain('Added 10 things');
    expect(fill()).toContain('Nothing added');
    const db = anonClient();
    await verifyEmailCode(db, REVIEW_EMAIL, CODE);
    const places = await listOwnPlaces(db, id);
    expect(places.filter((p) => p.kind === 'locker')).toHaveLength(1);
    const { data } = await db.from('items').select('id, owner_id');
    expect(data).toHaveLength(10);
    expect(data?.every((i) => i.owner_id === id)).toBe(true);
    const { data: me } = await serviceClient()
      .from('profiles')
      .select('role, home_unlimited, onboarded_at')
      .eq('id', id)
      .single();
    expect(me).toMatchObject({ role: 'customer', home_unlimited: false });
    expect(me?.onboarded_at).not.toBeNull();
  });

  it('opens no other account with a password or the fixed code', async () => {
    // This one has a password, as only test accounts do. The apps never try it.
    const email = `fixed-${Date.now()}@storage.test`;
    const { data, error } = await serviceClient().auth.admin.createUser({
      email,
      password: CODE,
      email_confirm: true,
    });
    if (error) throw error;
    await expect(verifyEmailCode(anonClient(), email, CODE)).rejects.toThrow();
    await serviceClient().auth.admin.deleteUser(data.user.id);
  });
});
