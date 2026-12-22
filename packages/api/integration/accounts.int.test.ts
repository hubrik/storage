import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptAgreement,
  agreementToAccept,
  createCustomer,
  deleteAccount,
  getDeletionBlockers,
  getLegalDocument,
  sendFeedback,
  startCardSetup,
} from '../src';
import { randomUUID } from 'node:crypto';
import { anonClient, serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';

const stripe = new StripeStandIn();

async function newCustomer(name: string) {
  const staff = await signedIn('staff@storage.test');
  const email = `account-${name.toLowerCase()}-${Date.now()}@storage.test`;
  const { profile } = await createCustomer(staff, { email, full_name: name });
  await serviceClient().auth.admin.updateUserById(profile.id, { password: 'password123' });
  return { id: profile.id, email, db: await signedIn(email) };
}

describe('accounts', () => {
  beforeAll(() => stripe.start());
  afterAll(() => stripe.stop());

  it('the agreement is public, and is asked for until it is accepted', async () => {
    const agreement = await getLegalDocument(anonClient(), 'agreement');
    expect(agreement.body).toContain('## What we cannot take');
    const { id, db } = await newCustomer('Ada');
    expect((await agreementToAccept(db, id))?.version).toBe(agreement.version);
    await acceptAgreement(db, agreement.version);
    expect(await agreementToAccept(db, id)).toBeNull();
  });

  it('a customer deletes their account: the person, card and photos go, the sign-in stops', async () => {
    const { id, email, db } = await newCustomer('Del');
    const svc = serviceClient();
    await startCardSetup(db); // Makes their Stripe customer.
    const { data: before } = await svc
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', id)
      .single();
    await sendFeedback(db, { id: randomUUID(), message: 'Goodbye' });

    // A thing that has already gone home, with a photo.
    const itemId = randomUUID();
    const path = `${itemId}/${randomUUID()}.jpg`;
    const { error: itemError } = await svc
      .from('items')
      .insert({ id: itemId, owner_id: id, status: 'returned', title: 'Lamp', description: 'Mine' });
    expect(itemError).toBeNull();
    const up = await svc.storage
      .from('item-photos')
      .upload(path, new TextEncoder().encode('jpeg'), { contentType: 'image/jpeg' });
    expect(up.error).toBeNull();
    await svc.from('item_photos').insert({ item_id: itemId, storage_path: path, kind: 'intake' });

    expect(await getDeletionBlockers(db)).toEqual([]);
    await deleteAccount(db);

    const { data: profile } = await svc
      .from('profiles')
      .select('full_name, email, deleted_at')
      .eq('id', id)
      .single();
    expect(profile).toMatchObject({ full_name: 'Deleted customer', email: null });
    expect(profile!.deleted_at).not.toBeNull();
    expect(stripe.callsTo('DELETE', `/v1/customers/${before!.stripe_customer_id}`)).toHaveLength(1);
    expect((await svc.from('item_photos').select('id').eq('item_id', itemId)).data).toEqual([]);
    expect((await svc.storage.from('item-photos').download(path)).data).toBeNull();
    const { error } = await anonClient().auth.signInWithPassword({
      email,
      password: 'password123',
    });
    expect(error).not.toBeNull();

    // The same person can start again later.
    const staff = await signedIn('staff@storage.test');
    const again = await createCustomer(staff, { email, full_name: 'Del Again' });
    expect(again.created).toBe(true);
    expect(again.profile.id).not.toBe(id);
  });

  it('an account with things in storage cannot be deleted, and the team cannot use this', async () => {
    const maya = await signedIn('maya@storage.test');
    expect((await getDeletionBlockers(maya)).join(' ')).toContain('still with us');
    await expect(deleteAccount(maya)).rejects.toThrow('still with us');
    const staff = await signedIn('staff@storage.test');
    await expect(deleteAccount(staff)).rejects.toThrow('Team accounts are removed by an admin');
  });
});
