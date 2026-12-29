// What a customer does on the website: book a pickup, sell, bring home, and see to their money.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  answerTeamInvitation,
  createStorageClient,
  getLegalDocument,
  inviteToTeam,
  listTeamsIAmOn,
  pickupOwnPlace,
  sendQueueOp,
  updateMyItem,
} from '@storage/api';
import { PNG } from 'pngjs';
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

async function signedIn(email: string) {
  const db = client(status.PUBLISHABLE_KEY);
  const { error } = await db.auth.signInWithPassword({ email, password: 'password123' });
  expect(error).toBeNull();
  return db;
}

async function newCustomer(name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: `${name} Porch` },
  });
  expect(made.error).toBeNull();
  return { id: made.data.user!.id, email, db: await signedIn(email) };
}

/** Something of theirs in a spot of its own, taken in by staff. */
async function storedThing(owner: Awaited<ReturnType<typeof newCustomer>>, title: string) {
  const { data: locker } = await svc.from('locations').select('id').eq('name', 'Locker C').single();
  const { data: spot } = await svc
    .from('locations')
    .insert({ parent_id: locker!.id, kind: 'spot', name: `W-${Date.now().toString(36)}` })
    .select()
    .single();
  const code = Array.from(
    { length: 8 },
    () => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 31)],
  ).join('');
  await svc.from('labels').insert({
    code,
    target_type: 'spot',
    target_id: spot!.id,
    assigned_at: new Date().toISOString(),
  });
  const id = randomUUID();
  const sent = await sendQueueOp(
    await signedIn('staff@storage.test'),
    { kind: 'intake', itemId: id, containerCode: code, ownerId: owner.id, size: 'oversized' },
    async () => new TextEncoder().encode('jpeg').buffer as ArrayBuffer,
  );
  expect(sent).toEqual({ ok: true });
  await updateMyItem(owner.db, id, { title, description: '' });
  return id;
}

/**
 * `title` is waited for: Next.js can send a page's title a moment after the page itself. When a page
 * shows a change it takes the title away for a moment too, so a check at that time is done again.
 */
async function expectAccessible(page: Page, title: string) {
  await expect(async () => {
    await expect(page).toHaveTitle(`${title} · STOR.IST`);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual(
      [],
    );
  }).toPass({ timeout: 20_000 });
}

/** The dev server builds a page on its first visit, which can take longer than the usual 5 seconds. */
const FIRST_VISIT = { timeout: 20_000 };
const photo = () => ({
  name: 'box.png',
  mimeType: 'image/png',
  buffer: PNG.sync.write(new PNG({ width: 80, height: 60 })),
});

test('book a pickup, add a photo, cancel it, and find the list kept', async ({ page }) => {
  test.setTimeout(90_000);
  const pat = await newCustomer('Pat');
  await signIn(page, pat.email, '/pickups');
  await expect(page.getByRole('heading', { name: 'Book a pickup' })).toBeVisible(FIRST_VISIT);
  await expect(page.getByRole('button', { name: 'Choose what you have first' })).toBeDisabled();
  await expectAccessible(page, 'Pickups');

  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'One more: Boxes' }).click();
  await page.getByRole('button', { name: 'One fewer: Boxes' }).click();
  await page.getByRole('button', { name: 'One more: Bikes' }).click();
  const book = page.getByRole('button', { name: 'Book pickup of 3 things' });
  await expect(page.getByText('The pickup is $20, however much you send.')).toBeVisible();

  // Each thing that is missing is asked for where it goes.
  await book.click();
  await expect(page.getByText('Pick a day.')).toBeVisible();
  await page.getByRole('group', { name: 'Day' }).locator('label').first().click();
  await book.click();
  await expect(page.getByText('Add your street address.')).toBeVisible();
  await expect(page.getByLabel('Address')).toBeFocused();
  await page.getByLabel('Address').fill('12 Baker St, Nelson');
  await page.getByLabel('Anything the driver should know?').fill('Stairs at the back');
  await book.click();
  await expect(page.getByText('Read the storage agreement and tick the box first.')).toBeVisible();
  await page.getByRole('checkbox', { name: /storage agreement/ }).check();
  // Our driver uses AI only after a yes, which is not ticked for them.
  const ai = page.getByRole('checkbox', { name: /^STOR\.IST may use AI/ });
  await expect(ai).not.toBeChecked();
  await ai.check();
  await expectAccessible(page, 'Pickups');
  await book.click();

  await expect(page.getByRole('heading', { name: 'Your pickup' })).toBeVisible();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expect(page.getByText('$20 for the pickup, on your monthly bill.')).toBeVisible();
  await expect(page.getByText('12 Baker St, Nelson')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add photo of Box' })).toHaveCount(2);
  await page.getByLabel('Photo of Bike').setInputFiles(photo());
  await expect(page.getByRole('button', { name: 'Add photo of Bike' })).toHaveCount(0);
  await expectAccessible(page, 'Pickups');

  await page.getByRole('button', { name: 'Cancel this pickup' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await page.getByRole('button', { name: 'Cancel this pickup' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByText('Pickup cancelled.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Boxes', { exact: true })).toHaveText('2');
  await expect(page.getByLabel('Bikes', { exact: true })).toHaveText('1');
  await expect(page.getByLabel('Address')).toHaveValue('12 Baker St, Nelson');
  await expect(ai).toBeChecked();
  // Accepted once is enough.
  await expect(page.getByRole('checkbox', { name: /storage agreement/ })).toHaveCount(0);
});

test('what is listed at home is on the pickup form, and can stay home', async ({ page }) => {
  test.setTimeout(90_000);
  const kim = await newCustomer('Kim');
  await acceptAgreement(kim.db, (await getLegalDocument(kim.db, 'agreement')).version);
  const place = randomUUID();
  await addOwnPlace(kim.db, { id: place, kind: 'site', name: 'Garage', parentId: null });
  await addOwnThings(kim.db, place, [
    { id: randomUUID(), title: 'Skis', size: 'medium' },
    { id: randomUUID(), title: 'Camp stove', size: 'small' },
  ]);
  expect(await pickupOwnPlace(kim.db, place, true)).toBe(2);

  await signIn(page, kim.email, '/pickups');
  await expect(page.getByText(/What you listed at home is here too/)).toBeVisible(FIRST_VISIT);
  await expectAccessible(page, 'Pickups');
  await page.getByRole('button', { name: 'Remove Camp stove' }).click();
  await expect(page.getByRole('button', { name: 'Remove Camp stove' })).toHaveCount(0);
  await page.getByRole('group', { name: 'Day' }).locator('label').first().click();
  await page.getByLabel('Address').fill('12 Baker St, Nelson');
  await page.getByRole('button', { name: 'Book pickup of 1 thing' }).click();
  await expect(page.getByRole('heading', { name: 'Your pickup' })).toBeVisible();
  await expect(page.getByText('Skis', { exact: true })).toBeVisible();

  // Cancelled: the skis are back home and still listed, the stove is not.
  await page.getByRole('button', { name: 'Cancel this pickup' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByRole('button', { name: 'Remove Skis' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Camp stove' })).toHaveCount(0);
});

test('change the details, sell, change the price, and bring it home', async ({ page }) => {
  test.setTimeout(120_000);
  const sam = await newCustomer('Sam');
  const id = await storedThing(sam, 'Old canoe');
  await signIn(page, sam.email, `/stuff/${id}`);
  await expect(page.getByRole('heading', { name: 'Old canoe', level: 1 })).toBeVisible(FIRST_VISIT);
  await expectAccessible(page, 'Old canoe');

  await page.getByRole('button', { name: 'Change the details' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Cedar canoe');
  await page.getByLabel('Brand').fill('Langley');
  await page.getByRole('combobox', { name: 'Condition' }).selectOption('good');
  await page.getByLabel('Asking price').fill('ten');
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await page.getByLabel('Asking price').fill('1,200');
  await page.getByLabel('Replacement cost').fill('3,000');
  await page.getByLabel('Notes for buyers').fill('Two paddles come with it.');
  await expectAccessible(page, 'Old canoe');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cedar canoe', level: 1 })).toBeVisible();
  await expect(page.getByText('Langley')).toBeVisible();
  await expect(page.getByText('Two paddles come with it.')).toBeVisible();
  await expect(page.getByText('$3,000', { exact: true })).toBeVisible();
  await page.getByLabel('Your photo').setInputFiles(photo());
  await expect(page.getByText('Photo added.')).toBeVisible();

  // Selling starts from that price.
  const choice = page.getByRole('region', { name: 'What should happen to it' });
  await choice.getByRole('radio', { name: /^Sell it/ }).check();
  await expect(choice.getByLabel('Your price')).toHaveValue('1200');
  await expect(choice.getByText('You get $840 after the 30% selling fee')).toBeVisible();
  await choice.getByLabel('Lowest price you would take').fill('1300');
  await expect(choice.getByText('This cannot be above the price.')).toBeVisible();
  await expect(choice.getByRole('button', { name: 'Sell it for $1,200' })).toBeDisabled();
  await choice.getByLabel('Lowest price you would take').fill('1000');
  await expectAccessible(page, 'Cedar canoe');
  await choice.getByRole('button', { name: 'Sell it for $1,200' }).click();
  await expect(choice.getByText(/^It is up for sale\./)).toBeVisible();
  await expect(page.getByText('$1,200 · we are checking it')).toBeVisible();

  await choice.getByLabel('Your price').fill('1100.50');
  await choice.getByRole('button', { name: 'Update price to $1,100.50' }).click();
  await expect(choice.getByText('The price is $1,100.50 now.')).toBeVisible();
  const { data: item } = await svc
    .from('items')
    .select('status, list_price, floor_price, replacement_cost, brand, condition')
    .eq('id', id)
    .single();
  expect(item).toEqual({
    status: 'for_sale',
    list_price: 110050,
    floor_price: 100000,
    replacement_cost: 300000,
    brand: 'Langley',
    condition: 'good',
  });

  await choice.getByRole('radio', { name: /^Keep it stored/ }).check();
  await choice.getByRole('button', { name: 'Take it off sale' }).click();
  await expect(choice.getByText('It is off sale and stays stored.')).toBeVisible();

  // Home at a time, then another time, then not after all.
  await choice.getByRole('radio', { name: /^Bring it home/ }).check();
  await choice
    .getByRole('radio', { name: /spots? left/ })
    .first()
    .check();
  await choice.getByRole('button', { name: 'Book this time' }).click();
  await expectAccessible(page, 'Cedar canoe');
  await choice.getByRole('button', { name: 'Yes, book it' }).click();
  await expect(choice.getByText('Booked. See you then.')).toBeVisible();
  await expect(choice.getByText(/^Your time: /)).toBeVisible();
  await choice.getByRole('button', { name: 'Change time' }).click();
  await choice
    .getByRole('radio', { name: /spots? left/ })
    .first()
    .check();
  await choice.getByRole('button', { name: 'Change to this time' }).click();
  await expect(choice.getByText('Your time is changed.')).toBeVisible();
  await expectAccessible(page, 'Cedar canoe');
  await choice.getByRole('button', { name: 'Keep it stored instead' }).click();
  await expect(choice.getByText('It stays stored.')).toBeVisible();
  await expect(choice.getByRole('radio', { name: /^Keep it stored/ })).toBeChecked();
});

test('someone on a team manages, or only looks', async ({ page }) => {
  test.setTimeout(90_000);
  const owner = await newCustomer('Olive');
  await acceptAgreement(owner.db, (await getLegalDocument(owner.db, 'agreement')).version);
  const id = await storedThing(owner, 'Piano bench');
  const helper = await newCustomer('Hal');
  await inviteToTeam(owner.db, helper.email, { role: 'view', spaceIds: null });
  const [invitation] = await listTeamsIAmOn(helper.db);
  await answerTeamInvitation(helper.db, invitation!.id, true);

  await signIn(page, helper.email, `/stuff/${id}`);
  await expect(page.getByText('Olive Porch lets you look at this.', { exact: false })).toBeVisible(
    FIRST_VISIT,
  );
  await expect(page.getByRole('button', { name: 'Change the details' })).toHaveCount(0);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await page.goto(`/pickups?of=${owner.id}`);
  await expect(page.getByText('No pickup is booked. Olive Porch can book one.')).toBeVisible(
    FIRST_VISIT,
  );

  await svc.from('team_members').update({ role: 'manage' }).eq('id', invitation!.id);
  await page.reload();
  await page.getByRole('button', { name: 'One more: Suitcases' }).click();
  await page.getByRole('group', { name: 'Day' }).locator('label').first().click();
  await page.getByLabel('Address').fill('5 Hall St, Nelson');
  await page.getByRole('button', { name: 'Book pickup of 1 thing' }).click();
  await expect(page.getByRole('heading', { name: 'Olive’s pickup' })).toBeVisible();
  const { data: pickup } = await svc
    .from('pickups')
    .select('customer_id')
    .eq('customer_id', owner.id)
    .single();
  expect(pickup).not.toBeNull();
  await page.goto(`/stuff/${id}`);
  await page.getByRole('radio', { name: /^Sell it/ }).check();
  await expect(page.getByText(/^Olive gets /)).toBeVisible();
});

test('money: the bill, the card, a payout by way of Stripe, and past bills', async ({ page }) => {
  test.setTimeout(90_000);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const mo = await newCustomer('Mo');
  await signIn(page, mo.email, '/money');
  await expect(page.getByRole('heading', { name: 'Money', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(page.getByText('No card yet.', { exact: false })).toBeVisible();
  await expect(page.getByText(/^You can ask for a payout once /)).toBeVisible();
  await expect(page.getByText('Your first bill comes on the first of next month.')).toBeVisible();
  await expectAccessible(page, 'Money');

  // What goes wrong is said right under the button.
  const said = 'Could not open the card page. Try again in a minute.';
  await page.route('**/functions/v1/billing-card', (route) =>
    route.fulfill({ status: 502, headers: cors, json: { error: said } }),
  );
  await page.getByRole('button', { name: 'Add a card' }).click();
  await expect(page.getByText(said)).toBeVisible();
  await page.route('**/functions/v1/billing-card', (route) => {
    if (route.request().method() !== 'OPTIONS')
      expect(route.request().postDataJSON()).toEqual({ from: 'money' });
    return route.fulfill({
      headers: cors,
      json: { url: 'http://localhost:3100/money?card=saved' },
    });
  });
  await page.getByRole('button', { name: 'Add a card' }).click();
  await expect(page.getByText(/^Waiting for Stripe to tell us/)).toBeVisible();
  // Stripe's message comes in, and the page finds out by itself.
  await svc.from('profiles').update({ card_brand: 'visa', card_last4: '4242' }).eq('id', mo.id);
  await expect(page.getByText(/^Visa ending 4242\./)).toBeVisible({ timeout: 10_000 });

  const past = new Date(Date.now() - 20 * 86_400_000).toISOString();
  const { error } = await svc.from('ledger_entries').insert({
    customer_id: mo.id,
    type: 'sale_credit',
    amount: -8000,
    description: 'Sold: test',
    idempotency_key: `web:${mo.id}`,
    available_at: past,
  });
  expect(error).toBeNull();
  let ready = false;
  await page.route('**/functions/v1/payout-onboarding', (route) =>
    route.fulfill({
      headers: cors,
      json: ready ? { ready } : { ready, url: 'http://localhost:3100/money?payouts=done' },
    }),
  );
  await page.goto('/money');
  await page.getByRole('button', { name: 'Add your bank account' }).click();
  await expect(page.getByText(/^Your bank details are with Stripe\./)).toBeVisible();
  // A press before the page has loaded all the way does nothing.
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Pay out $80' }).click();
  await expect(page.getByText(/^Stripe is still checking your details/)).toBeVisible();
  ready = true;
  await svc.from('profiles').update({ payouts_ready: true }).eq('id', mo.id);
  await page.getByRole('button', { name: 'Add your bank account' }).click();
  await expect(page.getByText(/^You asked for \$80 on /)).toBeVisible();
  await expectAccessible(page, 'Money');
});

test('money: what was paid for the Unlimited plan', async ({ page }) => {
  const una = await newCustomer('Una');
  await signIn(page, una.email, '/money');
  await expect(page.getByRole('heading', { name: 'Past bills' })).toBeVisible(FIRST_VISIT);
  // Not for those who never had it.
  await expect(page.getByRole('heading', { name: 'Unlimited plan' })).toBeHidden();

  const plan = await svc
    .from('home_plans')
    .insert({
      customer_id: una.id,
      external_id: `sub_${una.id}`,
      status: 'active',
      price_cents: 1500,
      period_end: '2027-02-01T20:00:00Z',
    })
    .select('id')
    .single();
  expect(plan.error).toBeNull();
  const payment = { plan_id: plan.data!.id, customer_id: una.id, amount_cents: 1500 };
  const { error } = await svc.from('home_plan_payments').insert([
    {
      ...payment,
      external_id: `in_1_${una.id}`,
      paid_at: '2026-12-01T20:00:00Z',
      refunded_cents: 500,
    },
    {
      ...payment,
      external_id: `in_2_${una.id}`,
      paid_at: '2027-01-01T20:00:00Z',
      refunded_cents: 0,
    },
  ]);
  expect(error).toBeNull();
  await page.reload();
  const paid = page.getByRole('region', { name: 'Unlimited plan' }).getByRole('listitem');
  await expect(paid).toHaveText([
    /January 1, 2027\s*\$15\s*Paid$/,
    /December 1, 2026\s*\$15\s*Paid\. \$5 paid back to you\.$/,
  ]);
  await expectAccessible(page, 'Money');
});

test('the plan bought in the iPhone app is changed at Apple, not here', async ({ page }) => {
  const ivy = await newCustomer('Ivy');
  const { error } = await svc.from('home_plans').insert({
    customer_id: ivy.id,
    source: 'apple',
    external_id: `apple_${ivy.id}`,
    status: 'active',
    price_cents: 1499,
    period_end: '2027-02-01T20:00:00Z',
  });
  expect(error).toBeNull();
  await signIn(page, ivy.email, '/places/plan');
  await expect(page.getByText('$14.99 a month. The next payment is on')).toBeVisible(FIRST_VISIT);
  await expect(page.getByRole('link', { name: 'your Apple subscriptions' })).toHaveAttribute(
    'href',
    'https://apps.apple.com/account/subscriptions',
  );
  await expect(page.getByRole('button', { name: 'Cancel the plan' })).toHaveCount(0);
  await expectAccessible(page, 'Your plan');
});
