import { execSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
const svc = client(status.SECRET_KEY);

const openAll = async () => {
  const { error } = await svc
    .from('settings')
    .update({ storage_open: true, selling_open: true })
    .eq('id', true);
  expect(error).toBeNull();
};
test.afterAll(openAll);

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

const FIRST_VISIT = { timeout: 20_000 };

test('storage and selling stay out of sight until they open, but not with early access', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  await openAll();
  const email = `lena-${Date.now()}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Lena Later' },
  });
  expect(made.error).toBeNull();
  const id = made.data.user!.id;

  // An admin closes both.
  const office = await (await browser.newContext()).newPage();
  await signIn(office, 'admin@storage.test', '/admin/settings');
  const open = office.getByRole('group', { name: 'Open to everyone' });
  await open.getByLabel(/^Storage with us/).uncheck();
  await open.getByLabel(/^Selling/).uncheck();
  await office.getByRole('button', { name: 'Save' }).click();
  await expect(office.getByText(/^Saved\./)).toBeVisible(FIRST_VISIT);
  await expectAccessible(office);

  // Someone new sees only what is at home.
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, '/stuff');
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link')).toHaveText(['My places', 'My stuff']);
  await expect(page.getByRole('link', { name: 'Add things' })).toBeVisible();
  await expect(page.getByText('Book a pickup')).toHaveCount(0);
  await expectAccessible(page);
  for (const path of ['/transfer', '/pickups', '/money', '/retrieve']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/stuff$/, FIRST_VISIT);
  }

  // Nor on the page of a place or a thing.
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, kite] = [crypto.randomUUID(), crypto.randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: kite, title: 'Kite', size: 'small' }]);
  await page.goto('/stuff');
  await expect(
    page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^(Stored|For sale)/ }),
  ).toHaveCount(0);
  await page.goto(`/places/${home}`);
  await page.getByLabel('Choose Kite').check(FIRST_VISIT);
  await expect(page.getByText(/pickup list|our storage/)).toHaveCount(0);
  await page.goto(`/stuff/${kite}`);
  await expect(page.getByRole('heading', { name: 'Kite', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(page.getByText(/pickup list|our storage/)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Sell/ })).toHaveCount(0);

  // With early access all of it is there.
  await office.goto(`/admin/customers/${id}`);
  const early = office.getByRole('region', { name: 'Early access' });
  await early.getByRole('button', { name: 'Give early access' }).click(FIRST_VISIT);
  await expect(early.getByRole('button', { name: 'Stop early access' })).toBeVisible();
  await expectAccessible(office);
  await page.goto('/transfer');
  await expect(page.getByRole('heading', { name: 'Transfer', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(menu.getByRole('link')).toHaveText([
    'My places',
    'My stuff',
    'Transfer',
    'Money',
    'Shop',
  ]);
  await page.goto(`/places/${home}`);
  await page.getByLabel('Choose Kite').check();
  await expect(page.getByRole('button', { name: 'Put on the pickup list' })).toBeVisible();
});
