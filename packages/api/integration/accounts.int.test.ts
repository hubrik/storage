import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptAgreement,
  addHostPhoto,
  addReceipt,
  agreementToAccept,
  createCustomer,
  deleteAccount,
  getDeletionBlockers,
  getLegalDocument,
  sendFeedback,
  setMyInsuranceDetails,
  startCardSetup,
} from '../src';
import { randomUUID } from 'node:crypto';
import { accept, addPhoto, listedThing, newCustomer } from './customers';
import { anonClient, serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';

const stripe = new StripeStandIn();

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

    // A thing that never came to us, with a photo.
    await accept(db);
    const itemId = await listedThing(db, 'Lamp');
    const path = await addPhoto(itemId, 'intake', 'jpeg');
    // And one of what they wanted to bring to a host.
    const hostPhoto = await addHostPhoto(db, {
      userId: id,
      id: randomUUID(),
      jpeg: new Blob(['jpeg'], { type: 'image/jpeg' }),
    });

    // And its receipt and serial number.
    const receiptId = randomUUID();
    const bytes = new TextEncoder().encode('jpeg').slice().buffer;
    await addReceipt(db, itemId, { id: receiptId, bytes, kind: 'jpg' });
    await setMyInsuranceDetails(db, itemId, { serialNumber: 'L1', bought: '2021' });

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
    expect(
      (await svc.storage.from('receipts').download(`${itemId}/${receiptId}.jpg`)).data,
    ).toBeNull();
    for (const table of ['item_receipts', 'item_insurance'] as const)
      expect((await svc.from(table).select('item_id').eq('item_id', itemId)).data).toEqual([]);
    expect((await svc.storage.from('host-photos').download(hostPhoto)).data).toBeNull();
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
