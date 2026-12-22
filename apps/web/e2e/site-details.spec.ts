import { randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { STAFF_STATE } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };

// The shared staff sign-in, so as not to compete for emailed codes with other tests.
test.use({ storageState: STAFF_STATE });

test('a site gets an address; its buyers see it, and why they were refunded', async ({
  page,
  browser,
}) => {
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const address = `${Date.now() % 1000} Front St, Nelson`;
  await page.goto('/admin/locations');
  await page.getByText('Edit Nelson unit').click();
  // Other tests add sites of their own: fill in the one that is open.
  const form = page.locator('details[open]');
  await form.getByLabel('Street address').fill(address);
  await form.getByLabel('City').fill('Nelson');
  await form.getByLabel('Phone').fill('250-555-0177');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Saved.')).toBeVisible();

  const { data: item } = await svc
    .from('items')
    .select('id, title, list_price')
    .eq('title', 'Snowboard and bindings')
    .single();
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/items/${item!.id}`);
  await expect(visitor.getByText('Collect it in Nelson')).toBeVisible();

  // Bought through the shop's own sale path.
  const buy = async () => {
    const token = randomUUID();
    const { error } = await svc.rpc('record_storefront_payment', {
      p_session_id: `cs_${token}`,
      p_payment_intent_id: `pi_${token}`,
      p_item_id: item!.id,
      p_amount: item!.list_price!,
      p_buyer_token: token,
      p_buyer_name: 'Pat Buyer',
      p_buyer_email: 'pat@buyer.test',
      p_buyer_phone: '250-555-0199',
    });
    expect(error).toBeNull();
    return token;
  };
  const first = await buy();
  const second = await buy();

  await visitor.goto(`/orders/${first}`);
  await expect(visitor.getByText(address, { exact: true })).toBeVisible();
  await expect(visitor.getByRole('link', { name: 'Get directions' })).toHaveAttribute(
    'href',
    /google\.com\/maps/,
  );
  await expect(visitor.getByRole('link', { name: '250-555-0177' })).toBeVisible();
  await visitor.goto(`/orders/${second}`);
  await expect(visitor.getByText(/Someone else bought it a moment before you/)).toBeVisible();

  // Cancelling puts it back on sale for the next run.
  const { data: order } = await svc.from('orders').select('id').eq('buyer_token', first).single();
  const cancelled = await svc.rpc('cancel_order', {
    p_order_id: order!.id,
    p_refund_id: `re_${first}`,
    p_reason: 'Test',
  });
  expect(cancelled.error).toBeNull();
  await visitor.goto(`/orders/${first}`);
  await expect(visitor.getByText(/We cancelled this order/)).toBeVisible();
  await visitor.context().close();
});
