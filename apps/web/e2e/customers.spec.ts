import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient, inviteToTeam } from '@storage/api';
import { STAFF_STATE, signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };

test('an admin finds a customer and changes their name, phone and email', async ({ page }) => {
  test.setTimeout(90_000);
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const stamp = Date.now().toString(36);
  const wrong = `wrong-${stamp}@storage.test`;
  const right = `right-${stamp}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email: wrong,
    email_confirm: true,
    user_metadata: { full_name: `Kit ${stamp}` },
  });
  expect(made.error).toBeNull();

  await signIn(page, 'admin@storage.test', '/admin');
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByLabel('Search').fill(stamp);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByText('1 customer', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: `Kit ${stamp}` }).click();

  const details = page.getByRole('region', { name: 'Details' });
  await details.getByLabel('Name').fill(`Kit Lee ${stamp}`);
  await details.getByLabel('Phone').fill('call me');
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(details.getByText('Enter a valid phone number')).toBeVisible();
  await expect(details.getByLabel('Name')).toHaveValue(`Kit Lee ${stamp}`);
  await details.getByLabel('Phone').fill('250 555 0123');
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(details.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: `Kit Lee ${stamp}` })).toBeVisible();

  const emails = page.getByRole('region', { name: 'Emails' });
  await emails.getByLabel('Main email').fill('maya@storage.test');
  await emails.getByRole('button', { name: 'Change email' }).click();
  await expect(emails.getByText('That email is already on another account')).toBeVisible({
    timeout: 20_000,
  });
  await emails.getByLabel('Main email').fill(right);
  await emails.getByRole('button', { name: 'Change email' }).click();
  await expect(
    emails.getByText(`Tell them to sign in with ${right}`, { exact: false }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(emails.getByLabel('Main email')).toHaveValue(right);
  await emails.getByRole('button', { name: `Remove ${wrong}` }).click();
  await expect(emails.getByRole('button', { name: `Remove ${wrong}` })).toHaveCount(0);

  const { data } = await svc
    .from('profiles')
    .select('full_name, phone, email')
    .eq('id', made.data.user!.id)
    .single();
  expect(data).toEqual({ full_name: `Kit Lee ${stamp}`, phone: '250 555 0123', email: right });
});

test.describe('as staff', () => {
  test.use({ storageState: STAFF_STATE });
  test('staff see a customer and their things, and cannot change them', async ({ page }) => {
    await page.goto('/admin/customers?q=maya%40storage');
    await page.getByRole('table').getByRole('link').first().click();
    await expect(page.getByText('Main email: maya@storage.test')).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });

  let cleanUp = async () => {};
  test.afterEach(() => cleanUp());

  test('staff search a customer’s things, with pictures, and see their history', async ({
    page,
  }) => {
    const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
      auth: { persistSession: false },
    });
    const { data: thing } = await svc
      .from('items')
      .select('id')
      .eq('title', 'Holiday decorations')
      .limit(1)
      .single();
    const path = `${thing!.id}/${Date.now()}.png`;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const up = await svc.storage
      .from('item-photos')
      .upload(path, png, { contentType: 'image/png' });
    expect(up.error).toBeNull();
    const added = await svc
      .from('item_photos')
      .insert({ item_id: thing!.id, storage_path: path, kind: 'intake' });
    expect(added.error).toBeNull();

    // The customer app's tests use the same things after this.
    cleanUp = async () => {
      await svc.from('item_photos').delete().eq('storage_path', path);
      await svc.storage.from('item-photos').remove([path]);
    };

    await page.goto('/admin/customers?q=maya%40storage');
    await page.getByRole('table').getByRole('link').first().click();
    const tabs = page.getByRole('navigation', { name: 'Customer pages' });
    await tabs.getByRole('link', { name: /^Stuff \(\d+\)$/ }).click();
    await page.getByLabel('Search their things').fill('holiday decoratoins');
    await page.getByRole('button', { name: 'Search' }).click();
    const row = page.getByRole('row').filter({ hasText: 'Holiday decorations' });
    await expect(row).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Sea kayak' })).toHaveCount(0);
    await expect
      .poll(() => row.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);

    await tabs.getByRole('link', { name: 'History' }).click();
    await expect(tabs.getByRole('link', { name: 'History' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByText('Accepted the storage agreement')).toBeVisible();
    await expect(page.getByText(/^Bill for/)).toHaveCount(0);
  });
});

test('a customer’s page says who is on their team', async ({ page }) => {
  const maya = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  const signedIn = await maya.auth.signInWithPassword({
    email: 'maya@storage.test',
    password: 'password123',
  });
  expect(signedIn.error).toBeNull();
  const helper = `helper-${Date.now()}@storage.test`;
  await inviteToTeam(maya, helper, { role: 'view', spaceIds: null });

  await signIn(page, 'admin@storage.test', `/admin/customers/${signedIn.data.user?.id}`);
  const line = page.getByRole('region', { name: 'Team' }).getByRole('listitem');
  await expect(line.filter({ hasText: helper })).toContainText(
    'Can look at everything · invited, has not said yes',
  );

  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  await svc.from('team_members').delete().eq('email', helper);
});
