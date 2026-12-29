// The home page, and the menu that is the same on every page.
import { execSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { formatCents } from '@storage/core';
import { signIn } from './auth';
import { latestCode } from './mail';

test.use({ storageState: { cookies: [], origins: [] } });

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };
const FIRST_VISIT = { timeout: 20_000 };

async function expectAccessible(page: Page) {
  await expect(page).toHaveTitle(/STOR\.IST/);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

async function expectMenu(page: Page, names: string[]) {
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText(names);
}

const VISITOR = ['Shop', 'How it works', 'About us', 'Contact'];
const CUSTOMER = ['My places', 'My stuff', 'Pickups', 'Deliveries', 'Money', 'Shop'];

test('a visitor gets one menu everywhere, and the home page leads to the app', async ({ page }) => {
  test.setTimeout(120_000);
  for (const path of [
    '/',
    '/shop',
    '/search',
    '/how-it-works',
    '/about',
    '/terms',
    '/app-terms',
    '/sign-in?next=/stuff',
  ]) {
    await page.goto(path);
    await expectMenu(page, VISITOR);
    await expect(page.getByRole('link', { name: 'STOR.IST, home page' })).toHaveAttribute(
      'href',
      '/',
    );
    await expect(page.getByRole('button', { name: /your account/ })).toHaveCount(0);
  }
  await page.getByRole('link', { name: 'STOR.IST, home page' }).click();
  await expect(page.getByRole('heading', { name: 'The art of keeping things' })).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expectAccessible(page);
  // Each of the four cards leads somewhere.
  const cards = page.getByRole('region', { name: 'Everything you own, looked after' });
  await expect(cards.getByRole('heading', { level: 3 })).toHaveText([
    'Organize',
    'Move',
    'Sell',
    'Buy',
  ]);
  await expect(cards.getByRole('link', { name: 'Visit the shop' })).toHaveAttribute(
    'href',
    '/shop',
  );
  await page.getByRole('main').getByRole('link', { name: 'Get the App' }).first().click();
  await expect(page.getByRole('heading', { name: 'Join the test group' })).toBeVisible(FIRST_VISIT);
  await expectAccessible(page);

  // Shared before the shop had a page of its own.
  await page.goto('/?city=Nelson');
  await expect(page).toHaveURL(/\/search\?city=Nelson$/);
  await expect(page.getByRole('link', { name: 'Shop' }).first()).toHaveAttribute(
    'aria-current',
    'true',
  );
});

test('the home page shows the room, what keeping things costs, and answers', async ({ page }) => {
  await page.goto('/');
  const room = page.getByRole('slider', { name: /full room and the clear room/ });
  await room.focus();
  await page.keyboard.press('End');
  await expect(room).toHaveValue('100');

  // The prices are the ones in Settings, whatever they are now.
  const { data, error } = await createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  })
    .from('settings')
    .select('shelf_price_cents, oversized_price_cents, intake_fee_cents, home_plan_price_cents')
    .single();
  expect(error).toBeNull();
  if (!data) return;
  const prices = page.getByRole('region', { name: 'What would you like out of the house?' });
  for (const name of ['Box of books', 'Tent', 'Skis'])
    await prices.getByRole('button', { name }).click();
  await expect(prices.getByText('About $0 a month')).toBeVisible();
  await prices.getByRole('button', { name: 'Armchair' }).click();
  await expect(
    prices.getByText(`About ${formatCents(data.oversized_price_cents)} a month`),
  ).toBeVisible();
  await prices.getByRole('button', { name: 'Guitar' }).click();
  await expect(
    prices.getByText(
      `About ${formatCents(data.oversized_price_cents + data.shelf_price_cents)} a month`,
    ),
  ).toBeVisible();
  await expect(prices.getByText(formatCents(2 * data.intake_fee_cents))).toBeVisible();

  // Another test may have added a place, so not always the one in Nelson.
  await expect(prices.getByText(/^One pickup in \w+/)).toBeVisible();

  const plans = page.getByRole('region', { name: 'Organize your own home' });
  await expect(plans.getByText(`${formatCents(data.home_plan_price_cents)} a month`)).toBeVisible();
  await expect(plans.getByRole('link', { name: 'Start for free' })).toHaveAttribute(
    'href',
    '/create-account',
  );
  await expect(plans.getByRole('link', { name: 'Get Unlimited' })).toHaveAttribute(
    'href',
    '/places/plan',
  );

  const questions = page.getByRole('region', { name: 'Good questions' });
  await questions.getByText('Can I stop at any time?').click();
  await expect(questions.getByText(/Book a time to collect your things/)).toBeVisible();
  await expectAccessible(page);
});

test('on a phone the menu opens from a button, and closes after a choice', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link')).toHaveCount(0);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBe(320);
  await menu.getByRole('button', { name: 'Menu' }).click();
  await expectMenu(page, VISITOR);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(menu.getByRole('link')).toHaveCount(0);
  await menu.getByRole('button', { name: 'Menu' }).click();
  await menu.getByRole('link', { name: 'Shop' }).click();
  await expect(page).toHaveURL(/\/shop$/, FIRST_VISIT);
  await expect(menu.getByRole('link')).toHaveCount(0);
});

test('a visitor creates an account from the home page', async ({ page }) => {
  test.setTimeout(120_000);
  const email = `ola-${Date.now()}@storage.test`;
  await page.goto('/');
  await page.getByRole('link', { name: 'Create an Account' }).first().click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible(FIRST_VISIT);
  await expectAccessible(page);
  await page.getByLabel('Name').fill('Ola Loft');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByText('Tick the box if you are 19 or older.')).toBeVisible(FIRST_VISIT);
  await page.getByLabel('I am 19 or older').check();
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${email}.`)).toBeVisible(FIRST_VISIT);
  await expectAccessible(page);
  await page.getByLabel('6-digit code').fill('000000');
  await expect(page.getByText('That code did not work.')).toBeVisible(FIRST_VISIT);
  await page.getByLabel('6-digit code').fill(await latestCode(email));
  await expect(page.getByRole('heading', { name: 'My stuff', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(page.getByRole('button', { name: /your account/ })).toHaveText('OL, your account');
  // An account from before we asked gets the question once, and then goes where it was going.
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const said = await svc.from('profiles').select('adult_at').eq('email', email).single();
  expect(said.data?.adult_at).toBeTruthy();
  await svc.from('profiles').update({ adult_at: null }).eq('email', email);
  await page.goto('/money');
  await expect(page.getByRole('heading', { name: 'One question first' })).toBeVisible(FIRST_VISIT);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Tick the box if you are 19 or older.')).toBeVisible(FIRST_VISIT);
  await page.getByLabel('I am 19 or older').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/money$/, FIRST_VISIT);
  await page.goto('/stuff');
  // Two equal ways to start: the app (a code to scan on a computer, a button on a phone), or a pickup.
  const start = page.getByRole('region', {
    name: 'Nothing here yet. How would you like to start?',
  });
  const code = start.getByRole('img', { name: 'QR code to get the app' });
  const app = start.getByRole('tab', { name: 'Get the App' });
  const pickup = start.getByRole('tab', { name: 'Book a pickup' });
  await expect(app).toHaveAttribute('aria-selected', 'true');
  await expect(code).toBeVisible();
  await expect(start.getByRole('link', { name: 'Get the App' })).toBeHidden();
  await expectAccessible(page);
  await pickup.click();
  await expect(code).toBeHidden();
  await expect(start.getByRole('heading', { name: 'We come and get it' })).toBeVisible();
  await expect(start.getByRole('link', { name: 'Book a pickup' })).toHaveAttribute(
    'href',
    '/pickups',
  );
  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await expectAccessible(page);
  await pickup.press('ArrowLeft');
  await expect(app).toBeFocused();
  await expect(code).toBeHidden();
  await expect(start.getByRole('link', { name: 'Get the App' })).toHaveAttribute('href', '/app');
  await expectAccessible(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  // With an account, there is nothing to create.
  await page.goto('/create-account');
  await expect(page).toHaveURL(/\/stuff$/, FIRST_VISIT);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Go to My stuff' }).first()).toBeVisible();
});

test('the QR code leads each kind of phone to its own page', async ({ browser }) => {
  for (const [userAgent, text] of [
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)', 'Join the test group'],
    ['Mozilla/5.0 (Linux; Android 16; Pixel 9)', /there is none for Android yet/],
  ] as const) {
    const context = await browser.newContext({ userAgent });
    const page = await context.newPage();
    await page.goto('/app');
    await expect(page).toHaveURL(/\/get-the-app/, FIRST_VISIT);
    await expect(page.getByText(text)).toBeVisible();
    await expectAccessible(page);
    await context.close();
  }
});

test('a customer has their own menu, changes their details, and signs out', async ({ page }) => {
  test.setTimeout(150_000);
  const email = `nia-${Date.now()}@storage.test`;
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const made = await svc.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: 'Nia Shelf' },
  });
  expect(made.error).toBeNull();
  await signIn(page, email, '/stuff');
  await expect(page.getByRole('heading', { name: 'My stuff', level: 1 })).toBeVisible(FIRST_VISIT);
  for (const path of ['/', '/shop', '/about', '/pickups', '/money', '/places']) {
    await page.goto(path);
    await expectMenu(page, CUSTOMER);
  }
  // The offer is above the header, except where the page itself has it. Closed, it stays away.
  const offer = page.getByRole('complementary', { name: 'Unlimited plan' });
  await expect(page.getByRole('region', { name: 'Organize your whole home' })).toBeVisible();
  await expect(offer).toHaveCount(0);
  await page.goto('/stuff');
  await expect(offer.getByText('for $15 a month')).toBeVisible();
  await expect(offer.getByRole('link', { name: 'Get Unlimited' })).toHaveAttribute(
    'href',
    '/places/plan',
  );
  await expectAccessible(page);
  await offer.getByRole('button', { name: 'Close this message' }).click();
  await expect(offer).toHaveCount(0);
  await page.goto('/money');
  await expect(page.getByRole('heading', { name: 'Money', level: 1 })).toBeVisible();
  await expect(offer).toHaveCount(0);
  const avatar = page.getByRole('button', { name: /your account/ });
  await expect(avatar).toHaveText('NS, your account');
  await avatar.click();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Your plan Free' })).toHaveAttribute(
    'href',
    '/places/plan',
  );
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Account details' }).click();
  await expect(page.getByRole('heading', { name: 'Account details' })).toBeVisible(FIRST_VISIT);
  await expect(page.getByRole('link', { name: 'Account details' })).toHaveCount(0);

  await page.getByLabel('Phone (the driver may call you)').fill('call me');
  await page.getByRole('button', { name: 'Save name and phone' }).click();
  await expect(page.getByText('Enter a valid phone number')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Nia Attic');
  await page.getByLabel('Phone (the driver may call you)').fill('250 555 0111');
  await page.getByRole('button', { name: 'Save name and phone' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(avatar).toHaveText('NA, your account');

  const extra = `extra-${email}`;
  await page.getByRole('button', { name: 'Add an email' }).click();
  await page.getByLabel('Email to add').fill(extra);
  await page.getByRole('button', { name: 'Send a code to it' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await expectAccessible(page);
  // The code goes out with the other emails, which a function sends. Read it where it waits.
  let code = '';
  await expect
    .poll(async () => {
      const { data } = await svc.from('emails').select('body').eq('to_email', extra);
      code = (data?.[0]?.body ?? '').match(/\b\d{6}\b/)?.[0] ?? '';
      return code;
    })
    .not.toBe('');
  await page.getByLabel('6-digit code').fill(code);
  await expect(page.getByText(`${extra} was added.`)).toBeVisible();
  await page.getByRole('button', { name: `Remove ${extra}` }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(page.getByText(`${extra} was removed.`)).toBeVisible();

  await avatar.click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'The art of keeping things' })).toBeVisible();
  await expectMenu(page, VISITOR);
});

test('the team gets to the back office from the user menu', async ({ page }) => {
  await signIn(page, 'staff@storage.test', '/account');
  await expect(page.getByText('You sign in with staff@storage.test.')).toBeVisible(FIRST_VISIT);
  await expectMenu(page, VISITOR);
  await page.getByRole('button', { name: /your account/ }).click();
  await page.getByRole('link', { name: 'Back office' }).click();
  await expect(page).toHaveURL(/\/admin$/, FIRST_VISIT);
});
