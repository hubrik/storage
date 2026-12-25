import { describe, expect, it } from 'vitest';
import { anonClient, serviceClient, signedIn } from './setup';

const email = () => `int-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@storage.test`;

describe('create-customer edge function', () => {
  it('lets staff add a customer, once', async () => {
    const staff = await signedIn('staff@storage.test');
    const address = email();
    const first = await staff.functions.invoke('create-customer', {
      body: { email: address, full_name: 'Int Test' },
    });
    expect(first.error).toBeNull();
    expect(first.data.created).toBe(true);

    const again = await staff.functions.invoke('create-customer', {
      body: { email: address.toUpperCase(), full_name: 'Int Test' },
    });
    expect(again.data.created).toBe(false);
    expect(again.data.profile.id).toBe(first.data.profile.id);
    // They may belong to another site: enough to pick them, and the access log says who looked.
    expect(Object.keys(again.data.profile).sort()).toEqual(['email', 'full_name', 'id', 'role']);
    const { data: log } = await serviceClient()
      .from('access_log')
      .select('action')
      .eq('subject_id', first.data.profile.id);
    expect(log).toEqual([{ action: 'customer_found' }]);

    await serviceClient().auth.admin.deleteUser(first.data.profile.id);
  });

  it('refuses customers and anonymous callers', async () => {
    const maya = await signedIn('maya@storage.test');
    const asCustomer = await maya.functions.invoke('create-customer', {
      body: { email: email(), full_name: 'X' },
    });
    expect(asCustomer.response?.status).toBe(403);
    const asAnon = await anonClient().functions.invoke('create-customer', {
      body: { email: email(), full_name: 'X' },
    });
    expect(asAnon.response?.status).toBe(401);
  });

  it('will not turn a team member into a customer', async () => {
    const staff = await signedIn('staff@storage.test');
    const res = await staff.functions.invoke('create-customer', {
      body: { email: 'driver@storage.test', full_name: 'X' },
    });
    expect(res.response?.status).toBe(409);
  });
});
