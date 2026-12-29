import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { addOwnPlace, addOwnThings, createStorageClient, listLabels } from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

/** `title` is waited for: Next.js can send a page's title a moment after the page itself. */
async function expectAccessible(page: Page, title: string) {
  await expect(page).toHaveTitle(`${title} · STOR.IST`);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

/** The dev server builds a page on its first visit, which can take longer than the usual 5 seconds. */
const FIRST_VISIT = { timeout: 20_000 };

test('an admin can switch it off and on, and the customer adds a garage, prints labels and draws the map', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const email = `robin-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Robin Garage' },
  });
  expect(made.error).toBeNull();
  const customerId = made.data.user!.id;

  // The customer finds it on. An admin can switch it off.
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, '/places');
  await expect(page.getByRole('heading', { name: 'My places' })).toBeVisible();
  await expect(page.getByText('Free plan: 0 of 1 area and 0 of 50 things.')).toBeVisible();
  await expectAccessible(page, 'My places');

  const office = await (await browser.newContext()).newPage();
  await signIn(office, 'admin@storage.test', `/admin/customers/${customerId}`);
  const section = office.getByRole('region', { name: 'Their own places' });
  await expect(section.getByText('Plan: Free.')).toBeVisible();
  await section.getByRole('button', { name: 'Switch it off' }).click();
  await expect(section.getByRole('button', { name: 'Switch it on' })).toBeVisible();
  await page.reload();
  await expect(page.getByText('This is switched off for your account.')).toBeVisible();
  await expect(page.getByLabel('Name of the place')).toHaveCount(0);
  await section.getByRole('button', { name: 'Switch it on' }).click();
  await expect(section.getByText('On. They can add to it now.')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Switch it off' })).toBeVisible();
  const ai = office.getByRole('region', { name: 'AI help' });
  await ai.getByRole('button', { name: 'Take the limit off' }).click();
  await expect(ai.getByText('They have no daily limit now.')).toBeVisible();
  await expect(ai.getByRole('button', { name: 'Put the limit back' })).toBeVisible();
  // The team has no places of their own here.
  await office.goto('/places');
  await expect(office.getByRole('heading', { name: 'This is for customers' })).toBeVisible(
    FIRST_VISIT,
  );

  await page.reload();
  await page.getByLabel('Name of the place').fill('Garage');
  await page.getByRole('button', { name: 'Add the place' }).click();
  await expect(page.getByRole('heading', { name: 'Garage', level: 1 })).toBeVisible(FIRST_VISIT);
  await page.getByLabel('Name').first().fill('Back room');
  await page.getByRole('button', { name: 'Add the area' }).click();
  await expect(page.getByText('Back room is added.')).toBeVisible();
  await expectAccessible(page, 'Garage');
  await expect(page.getByText('The free plan has 1 area.')).toBeVisible();
  await expect(page.getByLabel('What').getByRole('option', { name: 'Area' })).toHaveCount(0);
  await page
    .getByRole('region', { name: 'What is in it' })
    .getByRole('link', { name: 'Back room' })
    .click();
  await expect(page.getByRole('heading', { name: 'Back room', level: 1 })).toBeVisible();
  const add = page.getByRole('region', { name: 'Add to Back room' });
  await add.getByRole('button', { name: 'Add the shelf' }).click();
  await expect(add.getByText('Shelf 1 is added.')).toBeVisible();
  await add.getByLabel('What').selectOption('Bin');
  await add.getByRole('button', { name: 'Add the bin' }).click();
  await expect(add.getByText('Bin 1 is added.')).toBeVisible();
  await expect(page.getByText('Needs a label')).toBeVisible();

  // Everything at once, each under what it is in.
  await page.goto('/places');
  await page.getByRole('link', { name: 'Full list' }).click();
  await expect(page.getByRole('link', { name: 'Full list' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const room = page.getByRole('listitem').filter({ hasText: /^Area/ });
  await expect(room.getByRole('link')).toHaveText(['Back room', 'Shelf 1', 'Bin 1']);
  await expectAccessible(page, 'My places');
  await room.getByRole('link', { name: 'Back room' }).click();
  await expect(page.getByRole('heading', { name: 'Back room', level: 1 })).toBeVisible();

  // The map: the room gets its real size, and the bin is moved with the keys.
  await page.getByRole('link', { name: 'Arrange the map' }).click();
  await expect(page.getByRole('heading', { name: 'Arrange Back room' })).toBeVisible(FIRST_VISIT);
  await page.getByLabel('Width', { exact: true }).fill('12');
  await page.getByLabel('Width', { exact: true }).blur();
  await page.getByRole('button', { name: /^Bin 1, / }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await page.getByRole('button', { name: 'Save map' }).click();
  await expect(page.getByRole('heading', { name: 'Back room', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(page.getByText('Seen from above, to scale.', { exact: false })).toBeVisible();
  await expectAccessible(page, 'Back room');
  await page
    .getByRole('group', { name: 'Map of Back room' })
    .getByRole('link', { name: /^Shelf 1/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Shelf 1', level: 1 })).toBeVisible();

  // A sheet of labels.
  await page.getByRole('link', { name: 'Print labels' }).click();
  await page.getByLabel('How many').fill('3');
  await page.getByRole('button', { name: 'Make labels' }).click();
  await expect(page.getByText('3 labels')).toBeVisible();
  await expectAccessible(page, 'Print labels');
  const link = await page.getByRole('link', { name: 'Print on Letter paper' }).getAttribute('href');
  const pdf = await page.request.get(link!);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  // Not for anyone else, not even the team.
  expect((await office.request.get(link!)).status()).toBe(403);

  // Scanning the label of a bin with a phone's own camera opens it, for its owner only.
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const batch = new URL(link!, 'http://localhost').searchParams.get('batch')!;
  const [label] = await listLabels(db, { batchId: batch });
  const home = await db.from('locations').select('id').eq('name', 'Garage').single();
  const binId = randomUUID();
  await addOwnPlace(db, {
    id: binId,
    kind: 'bin',
    name: 'Tools',
    parentId: home.data!.id,
    labelCode: label!.code,
  });
  await addOwnThings(db, binId, [{ id: randomUUID(), title: 'Hammer drill', size: 'small' }]);
  await page.goto(`/l/${label!.code}`);
  await expect(page.getByRole('heading', { name: 'Tools', level: 1 })).toBeVisible();
  await expect(page.getByText('Hammer drill')).toBeVisible();

  // What it looks like and how big it is. Its own page has both, the list of places its picture.
  const details = page.getByRole('region', { name: 'Photo and size' });
  await expect(details.getByText('Not measured yet.')).toBeVisible();
  await details.getByLabel('Photo of Tools').setInputFiles({
    name: 'bin.png',
    mimeType: 'image/png',
    buffer: PNG.sync.write(new PNG({ width: 80, height: 60 })),
  });
  await expect(details.getByText('Photo saved.')).toBeVisible();
  await expect(details.getByRole('button', { name: 'Change the photo' })).toBeVisible();
  await details.getByLabel('Width').fill('24');
  await details.getByRole('button', { name: 'Save the size' }).click();
  await expect(details.getByText('Type both the width and the depth.')).toBeVisible();
  await details.getByLabel('Width').fill('24');
  await details.getByLabel('Depth').fill('18');
  await details.getByLabel('Height').fill('12');
  await details.getByRole('button', { name: 'Save the size' }).click();
  await expect(details.getByText('24 × 18 × 12 in')).toBeVisible();
  await expectAccessible(page, 'Tools');
  const file = await db.from('locations').select('photo_path').eq('id', binId).single();
  expect(file.data!.photo_path).toContain(binId);
  // The team cannot open the picture.
  const team = client(status.PUBLISHABLE_KEY);
  await team.auth.signInWithPassword({ email: 'admin@storage.test', password: 'password123' });
  const peek = await team.storage.from('place-photos').download(file.data!.photo_path!);
  expect(peek.error).not.toBeNull();

  await office.goto(`/l/${label!.code}`);
  await expect(office.getByText('Tools')).toHaveCount(0);
  await office.goto(`/places/${binId}`);
  await expect(office.getByText('Hammer drill')).toHaveCount(0);

  // With a thing in it, it stays. It can be renamed and moved.
  await page.goto(`/places/${binId}`);
  await page.getByRole('button', { name: 'Remove Tools' }).click();
  await page.getByRole('button', { name: 'Yes, remove Tools' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /things/ })).toBeVisible();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await page.getByLabel('Move it to').selectOption('Shelf 1, Back room, Garage');
  await page.getByRole('button', { name: 'Move it' }).click();
  await expect(
    page.getByRole('navigation', { name: 'Where this is' }).getByRole('link', { name: 'Shelf 1' }),
  ).toBeVisible();
  await expectAccessible(page, 'Tools');
});

test('the plan page shows what is free, what is paid, and what an admin gave', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const email = `pat-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Pat Planner' },
  });
  expect(made.error).toBeNull();
  const customerId = made.data.user!.id;
  const stripeId = `cus_${randomUUID()}`;
  await svc.from('profiles').update({ stripe_customer_id: stripeId }).eq('id', customerId);
  /** What the webhook does when Stripe has news. */
  const stripeSays = async (planStatus: string, cancels = false) => {
    const { error } = await svc.rpc('record_home_plan', {
      p_stripe_customer_id: stripeId,
      p_subscription_id: `sub_${customerId}`,
      p_status: planStatus,
      p_price: 1500,
      p_period_end: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      p_cancels: cancels,
    });
    expect(error).toBeNull();
  };

  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, '/places');
  await page
    .getByRole('region', { name: 'Organize your whole home' })
    .getByRole('link', { name: 'Get Unlimited' })
    .click();
  await expect(page.getByRole('heading', { name: 'Your plan', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(page.getByText('You use 0 of 1 area and 0 of 50 things.')).toBeVisible();
  const buy = page.getByRole('button', { name: 'Get Unlimited for $15 a month' });
  await expect(buy).toBeVisible();
  await expectAccessible(page, 'Your plan');
  // The order and the terms come first.
  await buy.click();
  const order = page.getByRole('region', { name: 'Check your order' });
  await expect(order.getByText('No tax is added, so the total is $15 CAD.')).toBeVisible();
  await expect(order.getByText('STOR.IST', { exact: true }).first()).toBeVisible();
  await order.getByText('Read the app and plan terms', { exact: true }).click();
  await expect(order.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await expectAccessible(page, 'Your plan');
  const pay = order.getByRole('button', { name: 'Subscribe for $15 a month' });
  await pay.click();
  await expect(order.getByText(/^For now Unlimited is only for people who live in/)).toBeVisible();
  const [bc, terms] = [
    order.getByRole('checkbox', { name: 'I live in British Columbia' }),
    order.getByRole('checkbox', { name: /^I have read the app and plan terms/ }),
  ];
  await expect(terms).not.toBeChecked();
  await bc.check();
  await pay.click();
  await expect(order.getByText('Read the terms and tick the box first.')).toBeVisible();
  await order.getByRole('button', { name: 'No thanks' }).click();
  await expect(buy).toBeVisible();

  // Back from Stripe, the page waits for the confirmation by itself.
  await page.goto('/places/plan?plan=started');
  await expect(page.getByText('Waiting for Stripe')).toBeVisible();
  await stripeSays('active');
  await expect(page.getByText('Thank you.')).toBeVisible(FIRST_VISIT);
  await page.getByRole('link', { name: 'Add a place' }).click();
  await expect(page.getByLabel('Name of the place')).toBeInViewport(FIRST_VISIT);
  // Nothing more to offer, here or above the header.
  await expect(page.getByRole('link', { name: 'Get Unlimited' })).toHaveCount(0);
  await page.goto('/stuff');
  await expect(page.getByRole('heading', { name: 'My stuff', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(page.getByRole('link', { name: 'Get Unlimited' })).toHaveCount(0);
  await page.getByRole('button', { name: /your account/ }).click();
  await page.getByRole('link', { name: 'Your plan Unlimited' }).click();
  await expect(page.getByRole('heading', { name: 'Your plan', level: 1 })).toBeVisible();
  await expect(page.getByText('$15 a month. The next payment is on')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel the plan' }).click();
  await expect(page.getByText('Everything on your list stays')).toBeVisible();
  await expectAccessible(page, 'Your plan');
  await stripeSays('active', true);
  await page.goto('/places/plan');
  await expect(page.getByText('nothing more is charged')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep the plan after all' })).toBeVisible();
  await stripeSays('past_due');
  await page.reload();
  await expect(page.getByText('did not go through')).toBeVisible();
  await expectAccessible(page, 'Your plan');

  const office = await (await browser.newContext()).newPage();
  await signIn(office, 'admin@storage.test', `/admin/customers/${customerId}`);
  const section = office.getByRole('region', { name: 'Their own places' });
  await expect(section.getByText('payment failed, being tried again, $15 a month')).toBeVisible();
  await stripeSays('canceled');
  await section.getByRole('button', { name: 'Give Unlimited for free' }).click();
  await expect(section.getByText('Plan: Unlimited, for free.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('It is free for you.')).toBeVisible();
});
