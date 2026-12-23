import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  confirmEmailCode,
  createCustomer,
  getMyProfile,
  listExtraEmails,
  makeMainEmail,
  requestEmailCode,
  sendEmailCode,
  startCardSetup,
  updateMyDetails,
} from '../src';
import { newCustomer } from './customers';
import { anonClient, SECRET_KEY, serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';

const MAILPIT = 'http://127.0.0.1:55324';
const stripe = new StripeStandIn();

async function codeFor(email: string): Promise<string> {
  // The scheduler does this every minute.
  await serviceClient().functions.invoke('send-emails', {
    body: {},
    headers: { Authorization: `Bearer ${SECRET_KEY}` },
  });
  for (let i = 0; i < 20; i++) {
    const found = (await (
      await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
    ).json()) as { messages: { ID: string }[] };
    if (found.messages[0]) {
      const mail = (await (
        await fetch(`${MAILPIT}/api/v1/message/${found.messages[0].ID}`)
      ).json()) as { Text: string };
      const code = /\b\d{6}\b/.exec(mail.Text)?.[0];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('No code arrived');
}

describe('editing an account', () => {
  beforeAll(() => stripe.start());
  afterAll(() => stripe.stop());

  it('changes the name and phone, and only your own', async () => {
    const { id, db } = await newCustomer('Nia');
    await updateMyDetails(db, id, { full_name: ' Nia Park ', phone: '250 555 0101' });
    expect(await getMyProfile(db)).toMatchObject({ full_name: 'Nia Park', phone: '250 555 0101' });
    await updateMyDetails(db, id, { full_name: 'Nia Park', phone: ' ' });
    expect((await getMyProfile(db))?.phone).toBeNull();
    const maya = await signedIn('maya@storage.test');
    await expect(updateMyDetails(maya, id, { full_name: 'X', phone: '' })).rejects.toThrow();
  });

  it('adds an email with the code sent to it, then signs in with it', async () => {
    const { id, email, db } = await newCustomer('Emi');
    await startCardSetup(db); // Makes their Stripe customer.
    const extra = `emi-work-${Date.now()}@storage.test`;

    await expect(makeMainEmail(db, extra)).rejects.toThrow('Add and confirm that email first');
    await requestEmailCode(db, extra);
    await expect(confirmEmailCode(db, extra, '000000')).rejects.toThrow('did not work');
    await confirmEmailCode(db, extra, await codeFor(extra));
    expect(await listExtraEmails(db, id)).toEqual([extra]);

    // It is not a second account, for the customer or for staff.
    await expect(sendEmailCode(anonClient(), extra)).rejects.toThrow('use your main email');
    const staff = await signedIn('staff@storage.test');
    const found = await createCustomer(staff, { email: extra, full_name: 'Emi' });
    expect(found).toMatchObject({ created: false, profile: { id } });

    // Someone else cannot take it.
    const maya = await signedIn('maya@storage.test');
    await expect(makeMainEmail(maya, extra)).rejects.toThrow('Add and confirm that email first');

    await makeMainEmail(db, extra);
    await makeMainEmail(db, extra); // A repeated tap changes nothing.
    expect((await getMyProfile(db))?.email).toBe(extra);
    expect(await listExtraEmails(db, id)).toEqual([email]);
    const signIn = (address: string) =>
      anonClient().auth.signInWithPassword({ email: address, password: 'password123' });
    expect((await signIn(extra)).data.user?.id).toBe(id);
    expect((await signIn(email)).error).not.toBeNull();
    await expect(sendEmailCode(anonClient(), email)).rejects.toThrow('use your main email');
  });
});
