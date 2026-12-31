// Someone connects their own eBay account and sells a thing at home there, on the website and with
// their AI. eBay is a stand-in.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { addMyPhoto, addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { EbayStandIn } from '../../../packages/api/integration/ebay-stand-in';
import { TestAi } from './ai-client';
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

const ebay = new EbayStandIn();
test.beforeAll(() => ebay.start());
test.afterAll(() => ebay.stop());

test('a thing at home is sold on their own eBay', async ({ page, baseURL }) => {
  test.setTimeout(150_000);
  process.env.STAND_IN_SITE_URL = baseURL;
  const email = `webebay-${Date.now()}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Eve Bay' },
  });
  expect(made.error).toBeNull();
  const me = made.data.user!.id;
  const plan = async (home_unlimited: boolean) => {
    const { error } = await svc
      .from('profiles')
      .update({ onboarded_at: new Date().toISOString(), home_unlimited })
      .eq('id', me);
    expect(error).toBeNull();
  };
  await plan(true);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, lamp, second] = [randomUUID(), randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [
    { id: lamp, title: 'Desk lamp', size: 'small' },
    { id: second, title: 'Floor lamp', size: 'small' },
  ]);
  for (const id of [lamp, second])
    await addMyPhoto(db, id, randomUUID(), new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer);
  await plan(false);

  await signIn(page, email, `/stuff/${lamp}`);
  const part = page.getByRole('region', { name: 'Sell it yourself' });
  const button = (name: string) => part.getByRole('button', { name, exact: true });
  const fine = async () =>
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);

  // It is part of the plan. Without it, they can still post it there themselves.
  await button('eBay').click();
  await expect(part.getByRole('link', { name: 'See Unlimited' })).toBeVisible();
  await expect(button('Copy the title')).toBeVisible();
  await fine();

  // eBay's page: first no, then yes.
  await plan(true);
  await page.goto('/ebay?declined=1');
  await expect(page).toHaveURL(/\/stuff$/);
  await page.goto(`/stuff/${lamp}`);
  await button('eBay').click();
  await button('Connect my eBay account').click();
  await page.getByRole('link', { name: 'Agree and continue' }).click();
  await expect(part.getByText('Your eBay account is connected.')).toBeVisible();
  await expect(part.getByText('Connected as stand_in_seller.')).toBeVisible();

  await expect(part.getByLabel('Title')).toHaveValue('Desk lamp');
  // They come back from eBay on a page that is still loading: what is typed before it listens is not heard.
  const price = part.getByLabel('Price', { exact: true });
  await expect(async () => {
    await price.fill('');
    await price.fill('45');
    await expect(price).toHaveAttribute('aria-invalid', 'false', { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await part.getByLabel('Your postal code').fill('V1L 4J5');
  await fine();
  await button('Next').click();
  await expect(part.getByLabel('Category on eBay')).toBeVisible();
  await part.getByLabel('Brand').fill('IKEA');
  await part.getByLabel('Type').selectOption('Desk Lamp');
  await fine();
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/web-asks.png` });
  await button('Put it on eBay').click();
  await expect(part.getByText('It is on eBay. We tell you when it sells.')).toBeVisible();
  await expect(part.getByText('$45, plus $15 for mailing, or pickup')).toBeVisible();
  await fine();
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/web-live.png` });

  // Changed, and taken off.
  await button('Change it').click();
  await part.getByLabel('Price', { exact: true }).fill('40');
  await part.getByLabel('They come and get it').uncheck();
  await button('Next').click();
  await part.getByLabel('Brand').fill('IKEA');
  await part.getByLabel('Type').selectOption('Desk Lamp');
  await button('Change it on eBay').click();
  await expect(part.getByText('$40, plus $15 for mailing')).toBeVisible();
  await button('Take it off eBay').click();
  await expect(part.getByText('It is off eBay.')).toBeVisible();
  await expect(button('Take it off eBay')).toHaveCount(0);

  // The same through their AI, after a yes.
  const ai = new TestAi('Claude');
  await page.goto(await ai.ask());
  await ai.connect(await ai.answer(page, 'Yes, connect Claude'));
  const asks = await ai.call('get_ebay_choices', { id: second, search: 'floor lamp' });
  expect(asks.data).toMatchObject({ account_connected: true, postal_code: 'V1L 4J5' });
  const terms = {
    id: second,
    title: 'Floor lamp',
    description: 'Works well.',
    price: 60,
    pickup: true,
    postal_code: 'V1L 4J5',
    category_id: asks.data.category_id,
    answers: { Brand: 'IKEA', Type: 'Floor Lamp' },
  };
  const first = await ai.call('put_on_ebay', terms);
  expect(first.data.ask_the_person).toContain('$60, pickup only');
  expect(await db.from('own_ebay_listings').select('item_id').eq('item_id', second)).toMatchObject({
    data: [],
  });
  const put = await ai.call('put_on_ebay', { ...terms, confirm_code: first.data.confirm_code });
  expect(put.words).toContain('https://www.ebay.ca/itm/');
  expect((await ai.call('take_off_ebay', { id: second })).failed).toBe(false);

  await page.goto(`/stuff/${lamp}`);
  await button('eBay').click();
  await button('Disconnect').click();
  await expect(button('Connect my eBay account')).toBeVisible();
});
