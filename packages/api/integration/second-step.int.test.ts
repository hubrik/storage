import { afterEach, describe, expect, it } from 'vitest';
import {
  addStaff,
  confirmAuthenticator,
  createCustomer,
  enterSecondStep,
  getSecondStep,
  listAccessLog,
  listAuthenticators,
  listSecondSteps,
  removeStaff,
  resetSecondStep,
  startAuthenticator,
} from '../src';
import { serviceClient, signedIn } from './setup';
import { totp } from './totp';

const SITE = '10000000-0000-4000-a000-000000000002';
const address = (name: string) =>
  `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@storage.test`;

async function newStaff() {
  const admin = await signedIn('admin@storage.test');
  const email = address('step');
  const { id } = await addStaff(admin, {
    email,
    full_name: 'Stella Step',
    phone: '',
    role: 'staff',
    site_id: SITE,
  });
  await serviceClient().auth.admin.updateUserById(id, { password: 'password123' });
  return { admin, email, id };
}

const setRequired = (on: boolean) =>
  serviceClient().from('settings').update({ second_step_required: on }).eq('id', true);

describe('the second sign-in step', () => {
  afterEach(async () => {
    await setRequired(false);
  });

  it('closes everything until the code is given, and an admin can reset it', async () => {
    const { admin, email, id } = await newStaff();
    const first = await signedIn(email);
    expect(await getSecondStep(first)).toBe('offered');
    // One that was started and left does not get in the way.
    await startAuthenticator(first);
    const { id: factor, secret, uri } = await startAuthenticator(first);
    expect(uri).toMatch(/^otpauth:\/\/totp\/STOR\.IST/);
    const wrong = totp(secret) === '000000' ? '111111' : '000000';
    await expect(confirmAuthenticator(first, factor, wrong)).rejects.toThrow('did not work');
    await confirmAuthenticator(first, factor, totp(secret));
    expect(await getSecondStep(first)).toBe('done');
    expect(await listAuthenticators(first)).toHaveLength(1);

    // Someone who can read their email gets no further than this.
    const next = await signedIn(email);
    expect(await getSecondStep(next)).toBe('enter');
    expect((await next.from('items').select('id')).data).toEqual([]);
    await expect(
      createCustomer(next, { email: address('nobody'), full_name: 'No Body' }),
    ).rejects.toThrow('Sign in first');
    // They cannot take the authenticator off, or add their own.
    await expect(startAuthenticator(next)).rejects.toThrow();
    expect((await next.auth.mfa.unenroll({ factorId: factor })).error).not.toBeNull();

    // A code works once, so give the next one.
    await enterSecondStep(next, totp(secret, Date.now() + 30_000));
    expect(await getSecondStep(next)).toBe('done');
    expect((await next.from('items').select('id')).data?.length).toBeGreaterThan(0);

    expect((await listSecondSteps(admin)).has(id)).toBe(true);
    await resetSecondStep(admin, id);
    expect((await listSecondSteps(admin)).has(id)).toBe(false);
    expect((await next.auth.refreshSession()).error).not.toBeNull();
    expect(await getSecondStep(await signedIn(email))).toBe('offered');
    expect((await listAccessLog(admin, id)).map((e) => e.action)).toContain('second_step_reset');
    await removeStaff(admin, id);
  });

  it('is asked of everyone once it is required', async () => {
    const { admin, email, id } = await newStaff();
    await setRequired(true);
    const them = await signedIn(email);
    expect(await getSecondStep(them)).toBe('set_up');
    expect((await them.from('items').select('id')).data).toEqual([]);
    const { id: factor, secret } = await startAuthenticator(them);
    await confirmAuthenticator(them, factor, totp(secret));
    expect(await getSecondStep(them)).toBe('done');
    expect((await them.from('items').select('id')).data?.length).toBeGreaterThan(0);
    // Customers never see it.
    expect(await getSecondStep(await signedIn('maya@storage.test'))).toBe('none');
    await setRequired(false);
    await removeStaff(admin, id);
  });
});
