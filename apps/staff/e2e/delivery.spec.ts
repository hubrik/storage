import { expect, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { admin, DRIVER, DRIVER_ID, newCode, newCustomer, signIn, status } from './people';

/** The seeded shelf B1. */
const SHELF_ID = '10000000-0000-4000-a000-0000000000b1';

/** A new customer with two bins in storage, both on a delivery for today, given to the driver. */
async function todaysDelivery() {
  const svc = admin();
  const { name, id: customerId, db: customer } = await newCustomer('Home');
  const staff = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await staff.auth.signInWithPassword({ email: 'staff@storage.test', password: 'password123' });

  const bins = [];
  for (const title of ['Snowshoes', 'Camp chairs']) {
    const [code, binName] = [newCode(), `T-${newCode()}`];
    await svc.from('labels').insert({ code });
    const binId = randomUUID();
    const bin = await staff
      .from('locations')
      .insert({ id: binId, parent_id: SHELF_ID, kind: 'bin', name: binName });
    if (bin.error) throw bin.error;
    const label = await staff.rpc('bind_label', {
      p_code: code,
      p_target_type: 'bin',
      p_target_id: binId,
    });
    if (label.error) throw label.error;
    const intake = await staff.rpc('intake_item', {
      p_item_id: randomUUID(),
      p_container_code: code,
      p_owner_id: customerId,
      p_size: 'small',
      p_title: title,
    });
    if (intake.error) throw intake.error;
    bins.push({ id: binId, name: binName, code, title });
  }

  const { data: days } = await customer.rpc('pickup_dates', {
    p_site_id: '10000000-0000-4000-a000-000000000002',
    p_count: 1,
  });
  const deliveryId = randomUUID();
  const booked = await customer.rpc('book_delivery', {
    p_delivery_id: deliveryId,
    p_bin_ids: bins.map((b) => b.id),
    p_date: (days as string[])[0],
    p_address: '401 Victoria St, Nelson',
  });
  if (booked.error) throw booked.error;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' });
  const given = await svc
    .from('deliveries')
    .update({ delivery_date: today, driver_id: DRIVER_ID })
    .eq('id', deliveryId);
  if (given.error) throw given.error;
  return { deliveryId, customerId, name, bins };
}

test('the driver scans the bins into the van and hands them over at the door', async ({ page }) => {
  const { deliveryId, customerId, name, bins } = await todaysDelivery();
  const [first, second] = [bins[0]!, bins[1]!];
  await signIn(page, DRIVER);
  await page.getByRole('button', { name: 'Deliveries' }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText('Today · 401 Victoria St, Nelson')).toBeVisible();

  const scan = async (code: string) => {
    await page.getByRole('button', { name: 'Type the code instead' }).click();
    await page.getByLabel('Label code').fill(code);
    await page.getByRole('button', { name: 'Use this code' }).click();
  };
  await scan(first.code);
  await expect(page.getByText(`Bin ${first.name} is in the van`)).toBeVisible();
  // Something that is not on the list stays out of the van.
  const other = newCode();
  await admin().from('labels').insert({ code: other });
  await scan(other);
  await expect(page.getByText('That is not a bin on this delivery')).toBeVisible();
  await scan(second.code);

  await page.getByRole('button', { name: 'Handed over' }).click();
  await expect(page.getByText('Type the name of whoever takes it in.')).toBeVisible();
  await page.getByLabel('Who takes it in?').fill('Kim');
  await page.getByRole('button', { name: 'Handed over' }).click();
  await expect(page.getByText(/^Delivered\. Take bins .* back empty\.$/)).toBeVisible();

  const svc = admin();
  const { data: delivery } = await svc
    .from('deliveries')
    .select('status, received_by')
    .eq('id', deliveryId)
    .single();
  expect(delivery).toEqual({ status: 'delivered', received_by: 'Kim' });
  const { data: things } = await svc.from('items').select('status').eq('owner_id', customerId);
  expect(things?.map((t) => t.status)).toEqual(['returned', 'returned']);
  const { data: fee } = await svc.from('ledger_entries').select('amount').eq('ref_id', deliveryId);
  expect(fee).toEqual([{ amount: 2000 }]);
});

test('nobody is home: everything goes back, and nothing is charged', async ({ page }) => {
  const { deliveryId, customerId, name, bins } = await todaysDelivery();
  await signIn(page, DRIVER);
  await page.getByRole('button', { name: 'Deliveries' }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();
  for (const bin of bins) {
    await page.getByRole('button', { name: 'Type the code instead' }).click();
    await page.getByLabel('Label code').fill(bin.code);
    await page.getByRole('button', { name: 'Use this code' }).click();
    await expect(page.getByText(`Bin ${bin.name} · in the van`)).toBeVisible();
  }
  await page.getByRole('button', { name: 'Nobody home, bring it back' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByText(/^Cancelled\. Put bins .* back in place\.$/)).toBeVisible();

  const svc = admin();
  const { data: things } = await svc.from('items').select('status').eq('owner_id', customerId);
  expect(things?.map((t) => t.status)).toEqual(['stored', 'stored']);
  const { data: fee } = await svc.from('ledger_entries').select('id').eq('ref_id', deliveryId);
  expect(fee).toEqual([]);
});
