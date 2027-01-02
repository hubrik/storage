// Someone sells a thing at home on their own account elsewhere: we help with the words, and keep track.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { addMyPhoto, addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('a thing at home is posted on other sites, sold, and back again', async ({ page }) => {
  test.setTimeout(90_000);
  const email = `websell-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Web Seller' },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, skis] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: skis, title: 'Skis', size: 'large' }]);
  await addMyPhoto(db, skis, randomUUID(), new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer);
  await svc
    .from('items')
    .update({ brand: 'Rossignol', condition: 'good', list_price: 4500, floor_price: 3000 })
    .eq('id', skis);

  await signIn(page, email, `/stuff/${skis}`);
  const part = page.getByRole('region', { name: 'Sell it yourself' });
  await expect(part).toBeVisible({ timeout: 20_000 });
  const button = (name: string) => part.getByRole('button', { name, exact: true });
  const fine = async () =>
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);

  await expect(button('eBay')).toBeVisible();
  await expect(button('Kijiji')).toHaveCount(0);
  await button('Other marketplaces').click();
  await button('Copy the title').click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('Rossignol Skis');
  await expect(part.getByText('Condition: Good')).toBeVisible();
  await expect(part.getByText('$45')).toBeVisible();
  await expect(part.getByText('$30')).toHaveCount(0);
  await expect(part.getByRole('link', { name: 'Open Kijiji' })).toHaveAttribute(
    'href',
    /^https:\/\/www\.kijiji\.ca\//,
  );
  const saved = page.waitForEvent('download');
  await part.getByRole('link', { name: 'Save photo 1' }).click();
  expect((await saved).suggestedFilename()).toBe('photo-1.jpg');
  await fine();
  await expect(part.getByRole('link', { name: /^Open / })).toHaveCount(5);
  await expect(part.getByRole('link', { name: 'Open eBay' })).toHaveCount(0);
  await button('I posted it on Kijiji').click();
  await expect(button('I took it off Kijiji')).toBeVisible();
  await expect(part.getByText('You posted it here.')).toBeVisible();

  await part.getByLabel('Name of the site').fill('Ski swap');
  await button('I posted it').click();
  await expect(button('I took it off Ski swap')).toBeVisible();

  await button('It sold').click();
  await part.getByLabel('What it sold for').fill('40');
  await part.getByLabel('Where it sold').selectOption('Kijiji');
  await fine();
  await button('It sold').click();
  const sold = page.getByRole('region', { name: 'You sold it' });
  await expect(sold.getByText('Sold for $40 on Kijiji.')).toBeVisible();
  // It was not our sale.
  await expect(page.getByText(/selling fee/)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Where it is' })).toHaveCount(0);
  await fine();
  await sold.getByRole('button', { name: 'I took it off Ski swap' }).click();
  await expect(sold.getByRole('button', { name: 'I took it off Ski swap' })).toHaveCount(0);

  await sold.getByRole('button', { name: 'It did not sell after all' }).click();
  await expect(page.getByRole('region', { name: 'Where it is' })).toBeVisible();
  const { data } = await db.from('items').select('status, location_id').eq('id', skis).single();
  expect(data).toEqual({ status: 'stored', location_id: home });
});
