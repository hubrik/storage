import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  changeCustomerEmail,
  getCustomer,
  listCustomerHistory,
  listCustomers,
  listCustomerStuff,
  listExtraEmails,
  removeCustomerEmail,
  startCardSetup,
} from '../src';
import { accept, newCustomer } from './customers';
import { anonClient, serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';

const stripe = new StripeStandIn();

describe('customers in the back office', () => {
  beforeAll(() => stripe.start());
  afterAll(() => stripe.stop());

  it('shows all of one customer’s things, and what happened, to staff', async () => {
    const staff = await signedIn('staff@storage.test');
    const maya = (await listCustomers(staff, { q: 'maya@storage' })).rows[0]!;
    const stuff = await listCustomerStuff(staff, maya.id);
    const { count } = await serviceClient()
      .from('items')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', maya.id)
      .is('removed_at', null);
    expect(stuff).toHaveLength(count!);
    expect(stuff.some((t) => t.name === 'Board games')).toBe(false);

    const all = await listCustomerHistory(staff, maya, 1, 500);
    expect(all.events.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['scan', 'accepted', 'joined']),
    );
    // Small pages have the same events, each once.
    const items = (events: typeof all.events) =>
      events.flatMap((e) => (e.kind === 'scan' ? e.items.map((i) => i.id) : [e.key]));
    const seen: string[] = [];
    for (let page = 1, more = true; more; page++) {
      const part = await listCustomerHistory(staff, maya, page, 7);
      seen.push(...items(part.events));
      more = part.more;
    }
    expect(seen).toEqual(items(all.events));
  });

  it('puts bills in the history for admins only', async () => {
    const { id, db: billie } = await newCustomer('Billie');
    await accept(billie);
    const { error } = await serviceClient().from('statements').insert({
      customer_id: id,
      period: '2026-11-01',
      total_charges: 2500,
      credit_applied: 0,
      amount_due: 2500,
      status: 'due',
    });
    expect(error).toBeNull();
    // A pickup makes them a customer of the site.
    const booked = await serviceClient().from('pickups').insert({
      customer_id: id,
      site_id: '10000000-0000-4000-a000-000000000002',
      address: '1 Baker St, Nelson',
      pickup_date: '2026-11-03',
      status: 'cancelled',
    });
    expect(booked.error).toBeNull();
    const kinds = async (who: string) => {
      const db = await signedIn(who);
      const customer = (await getCustomer(db, id))!;
      return (await listCustomerHistory(db, customer)).events.map((e) => e.kind);
    };
    expect(await kinds('admin@storage.test')).toContain('bill');
    expect(await kinds('staff@storage.test')).not.toContain('bill');
  });

  it('lists customers with how many things are here, and never the team', async () => {
    const staff = await signedIn('staff@storage.test');
    const maya = (await listCustomers(staff, { q: 'maya@storage' })).rows;
    expect(maya).toHaveLength(1);
    const { count } = await serviceClient()
      .from('items')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', maya[0]!.id)
      .is('removed_at', null)
      .in('status', ['stored', 'for_sale', 'sold', 'return_requested', 'ready']);
    expect(maya[0]!.things).toBe(count);
    expect((await listCustomers(staff, { q: 'driver@storage.test' })).rows).toEqual([]);
    expect((await listCustomers(staff, { page: 9999 })).rows).toEqual([]);
    const { data: driver } = await serviceClient()
      .from('profiles')
      .select('id')
      .eq('email', 'driver@storage.test')
      .single();
    expect(await getCustomer(staff, driver!.id)).toBeNull();
    // Someone with nothing here is still listed, for admins. Staff see the customers of their sites.
    const { id, email } = await newCustomer('Zero');
    const admin = await signedIn('admin@storage.test');
    expect((await listCustomers(admin, { q: email })).rows).toMatchObject([{ id, things: 0 }]);
    expect((await listCustomers(staff, { q: email })).rows).toEqual([]);
    expect(await getCustomer(staff, id)).toBeNull();
  });

  it('an admin changes the email a customer signs in with, and takes the old one off', async () => {
    const { id, email, db } = await newCustomer('Typo');
    await startCardSetup(db); // Makes their Stripe customer.
    const right = `right-${Date.now()}@storage.test`;
    const admin = await signedIn('admin@storage.test');
    const staff = await signedIn('staff@storage.test');

    await expect(changeCustomerEmail(staff, id, right)).rejects.toThrow('Only admins');
    await expect(changeCustomerEmail(db, id, right)).rejects.toThrow('Only admins');
    await expect(changeCustomerEmail(admin, id, 'maya@storage.test')).rejects.toThrow(
      'That email is already on another account',
    );
    const other = await newCustomer('Other');
    const taken = `extra-${Date.now()}@storage.test`;
    await changeCustomerEmail(admin, other.id, taken); // Its old email is now an extra one.
    await expect(changeCustomerEmail(admin, id, other.email)).rejects.toThrow(
      'That email is already on another account',
    );
    const { data: team } = await serviceClient()
      .from('profiles')
      .select('id')
      .eq('email', 'staff@storage.test')
      .single();
    await expect(changeCustomerEmail(admin, team!.id, right)).rejects.toThrow('not a customer');

    await changeCustomerEmail(admin, id, right);
    await changeCustomerEmail(admin, id, right); // A repeated press changes nothing.
    expect((await getCustomer(admin, id))?.email).toBe(right);
    expect(await listExtraEmails(admin, id)).toEqual([email]);
    const signIn = (address: string) =>
      anonClient().auth.signInWithPassword({ email: address, password: 'password123' });
    expect((await signIn(right)).data.user?.id).toBe(id);
    expect((await signIn(email)).error).not.toBeNull();

    await expect(removeCustomerEmail(staff, id, email)).rejects.toThrow('Only admins');
    await removeCustomerEmail(admin, id, email);
    expect(await listExtraEmails(admin, id)).toEqual([]);
  });
});
