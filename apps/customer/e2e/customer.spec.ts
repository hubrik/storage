import { expect, test } from '@playwright/test';
import { sellItem, withdrawItem } from '@storage/api';
import {
  axe,
  closeThing,
  openApp as signIn,
  openFromMenu,
  openPart,
  part,
  smallTargets,
} from './helpers';
import { asJordan, putInShop } from './jordan';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

test('Maya sees her own things, finds them by typing; the screens pass contrast and target-size checks', async ({
  page,
}) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'My stuff', exact: true })).toBeVisible();
  await expect(page.getByText('Hi Maya,')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Sea kayak/ })).toBeVisible();
  // Jordan's things are not here.
  await expect(page.getByText('Camping stove')).toHaveCount(0);

  await page.getByRole('button', { name: /^For sale · / }).click();
  await expect(page.getByRole('button', { name: /Snowboard and bindings/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sea kayak/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^All · / }).click();

  const search = page.getByLabel('Search my stuff');
  await search.fill('KAYAK');
  await expect(page.getByRole('button', { name: /Sea kayak/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Winter tires/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'All · 1' })).toBeVisible();
  await search.fill('zebra');
  await expect(page.getByText('Nothing here matches “zebra”.')).toBeVisible();
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Clear the search' }).click();
  await expect(page.getByRole('button', { name: /Winter tires/ })).toBeVisible();

  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
});

test('sell an item, change its price, take it off sale', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /4-person tent/ }).click();
  await expect(page.getByRole('heading', { name: '4-person tent' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // What is typed is kept, also when the screen is closed at once.
  const notes = `Two poles, ${Date.now().toString(36)}`;
  await openPart(page, 'Notes');
  await page.getByLabel('Notes for buyers').fill(notes);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await closeThing(page);
  await page.getByRole('button', { name: /4-person tent/ }).click();
  await expect(part(page, 'Notes', notes)).toBeVisible();

  await page.getByRole('button', { name: 'Sell it', exact: true }).click();
  // A price kept from an earlier sale is offered again; otherwise $50.
  const confirm = page.getByRole('button', { name: /^Sell it for \$/ });
  const start = Number((await confirm.textContent())!.replace(/[^0-9]/g, ''));
  const dollars = (cents: number) =>
    `$${Math.floor(cents / 100)}${cents % 100 ? '.' + String(cents % 100).padStart(2, '0') : ''}`;
  await expect(
    page.getByText(`You get ${dollars(start * 70)} after the 30% selling fee`),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Raise your price by $5' }).click();
  const price = start + 5;
  await expect(
    page.getByText(`You get ${dollars(price * 70)} after the 30% selling fee`),
  ).toBeVisible();
  // A price can be typed, and an empty one cannot be used.
  const typed = page.getByLabel('Your price', { exact: true });
  await typed.fill('');
  await expect(page.getByRole('button', { name: 'Type a price first' })).toBeDisabled();
  await typed.fill('37.50');
  await expect(page.getByRole('button', { name: 'Sell it for $37.50' })).toBeVisible();
  await typed.fill(String(price));
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: `Sell it for $${price}` }).click();

  await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible();
  const tent = page.getByRole('button', { name: /4-person tent/ });
  await expect(tent).toContainText(`$${price} · we are checking it`);

  await tent.click();
  await page.getByRole('button', { name: 'Change price' }).click();
  await expect(page.getByRole('button', { name: `Update price to $${price}` })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Take it off sale' }).click();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Yes, take it off sale' }).click();
  await expect(page.getByRole('button', { name: /4-person tent/ })).toContainText('Bin B-14');
});

test('book a pickup by tapping, cancel it, and find it kept', async ({ page }) => {
  await signIn(page);
  await openFromMenu(page, 'Transfer');
  await page.getByRole('button', { name: /^Pick up/ }).click();
  const heading = page.getByRole('heading', { name: /Book a pickup|Your pickup/ });
  await expect(heading).toBeVisible();
  if ((await heading.textContent()) === 'Your pickup') {
    await page.getByRole('button', { name: 'Cancel this pickup' }).click();
    await page.getByRole('button', { name: 'Yes, cancel it' }).click();
    await expect(page.getByRole('heading', { name: 'Book a pickup' })).toBeVisible();
  }
  // Things kept from an earlier run, once they have loaded.
  await expect(page.getByRole('button', { name: /^(Add |One more: )Boxes$/ })).toBeVisible();
  const remove = page.getByRole('button', { name: /^(Remove |One fewer: )/ });
  while (await remove.count()) await remove.first().click();
  await page.getByLabel('Street address').fill('12 Baker St, Nelson');
  await expect(page.getByRole('button', { name: 'Tap what you have first' })).toBeDisabled();
  await page.getByRole('button', { name: 'Add Boxes' }).click();
  await page.getByRole('button', { name: 'One more: Boxes' }).click();
  await page.getByRole('button', { name: 'One more: Boxes' }).click();
  await page.getByRole('button', { name: 'One fewer: Boxes' }).click();
  await expect(page.getByLabel('Boxes: 2')).toBeVisible();
  await page.getByRole('button', { name: 'Add Bikes' }).click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await expect(page.getByText('The pickup is $20, however much you send.')).toBeVisible();
  await page.getByRole('button', { name: 'Book pickup of 3 things' }).click();
  await expect(page.getByText('Pick a day.')).toBeInViewport();
  await page.getByRole('radio').first().click();
  await page.getByRole('button', { name: 'Book pickup of 3 things' }).click();

  await expect(page.getByRole('heading', { name: 'Your pickup' })).toBeVisible();
  // One entry each, so the driver can label each.
  await expect(page.getByRole('button', { name: 'Add photo of Box' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Add photo of Bike' })).toBeVisible();
  expect(await axe(page)).toEqual([]);

  await page.getByRole('button', { name: 'Cancel this pickup' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('heading', { name: 'Your pickup' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel this pickup' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByRole('heading', { name: 'Book a pickup' })).toBeVisible();
  // The list is there for next time.
  await expect(page.getByLabel('Boxes: 2')).toBeVisible();
  await expect(page.getByLabel('Bikes: 1')).toBeVisible();
  await expect(page.getByLabel('Street address')).toHaveValue('12 Baker St, Nelson');
});

test('bring something home at a booked time, change the time, then keep it', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^Stored · / }).click();
  // Any stored thing except the tent, which the selling test uses.
  const card = page
    .getByRole('button', { name: /^Stored/ })
    .filter({ hasText: /Bin|spot/ })
    .filter({ hasNotText: '4-person tent' })
    .first();
  const name = (await card.locator('div[dir="auto"]').nth(1).textContent())!;
  await card.click();
  await page.getByRole('button', { name: 'Bring it home' }).click();
  const slot = page.getByRole('radio', { name: /spots? left/ }).first();
  await slot.click();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Book this time' }).click();
  await page.getByRole('button', { name: 'Yes, book it' }).click();
  await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible();
  await page.getByRole('button', { name: /^Coming home · / }).click();
  await page.getByRole('button', { name }).click(); // A name can hold brackets.

  await page.getByRole('button', { name: 'Change time' }).click();
  await page
    .getByRole('radio', { name: /spots? left/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Change to this time' }).click();
  await expect(page.getByText('Your time is changed.')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Keep it stored instead' }).click();
  await expect(page.getByText(`${name} stays stored.`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bring it home' })).toBeVisible();
});

test('money: this month, card, money from sales and past bills', async ({ page }) => {
  await signIn(page);
  await openFromMenu(page, 'Money');
  await expect(page.getByText(/^to pay/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Card for your bill' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Add a card|Change card/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Money from your sales' })).toBeVisible();
  await expect(page.getByText('Ready to pay out')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Past bills' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
});

test('money: what was paid for the Unlimited plan', async ({ page }) => {
  const paid = { amount_cents: 1500, currency: 'CAD', refunded_cents: 0, dispute: null };
  await page.route('**/rest/v1/home_plan_payments*', (route) =>
    route.fulfill({
      status: 200,
      headers: cors,
      json: [
        { ...paid, id: '7d1f7c1e-3f0a-4d0e-9a53-0f1b1a2c3d4e', paid_at: '2027-01-01T20:00:00Z' },
        {
          ...paid,
          id: '7d1f7c1e-3f0a-4d0e-9a53-0f1b1a2c3d4f',
          paid_at: '2026-12-01T20:00:00Z',
          refunded_cents: 1500,
        },
      ],
    }),
  );
  await signIn(page);
  await openFromMenu(page, 'Money');
  await expect(page.getByRole('heading', { name: 'Unlimited plan' })).toBeVisible();
  await expect(page.getByText('January 1, 2027')).toBeVisible();
  await expect(page.getByText('Paid back to you')).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('money: a payout that fails says so right under its button', async ({ page }) => {
  await page.route('**/rest/v1/rpc/payout_summary*', (route) =>
    route.fulfill({
      status: 200,
      headers: cors,
      json: {
        credit: 3200,
        owed: 0,
        payable: 3200,
        pending_credit: 0,
        next_available_at: null,
        minimum: 2500,
        bank_ready: false,
        open_request: null,
      },
    }),
  );
  const said = 'Could not open the bank account page. Try again in a minute.';
  await page.route('**/functions/v1/payout-onboarding', (route) =>
    route.fulfill({ status: 502, headers: cors, json: { error: said } }),
  );
  await signIn(page);
  await openFromMenu(page, 'Money');
  const button = page.getByRole('button', { name: 'Add your bank account' });
  await button.click();
  const message = page.getByRole('alert').filter({ hasText: said });
  await expect(message).toBeInViewport();
  const [b, m] = [await button.boundingBox(), await message.boundingBox()];
  const gap = m!.y - (b!.y + b!.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(24);
  expect(await axe(page)).toEqual([]);
});

test('shop: things for sale, with your own marked and not for you to buy', async ({ page }) => {
  const jordan = await asJordan();
  const { data: stove, error } = await jordan
    .from('items')
    .select('id')
    .eq('title', 'Camping stove')
    .single();
  expect(error).toBeNull();
  await sellItem(jordan, stove!.id, { listPrice: 5500, floorPrice: 5000 });
  try {
    await putInShop(stove!.id, {
      title: 'Camping stove',
      description: '',
      category: 'outdoors',
      kind: null,
      brand: '',
      model: '',
      color: 'Green',
      condition: 'good',
      condition_note: 'One dented corner.',
      width_cm: null,
      depth_cm: null,
      height_cm: null,
    });
    await signIn(page);
    await page.getByRole('tab', { name: 'Shop' }).click();
    const card = page.getByRole('button', { name: /^Camping stove/ });
    await expect(card).toContainText('$55');
    // Maya's snowboard is for sale too, but it is hers.
    const hers = page.getByRole('button', { name: /^Yours.*Snowboard and bindings/ });
    await expect(hers).toBeVisible();
    await expect(card).not.toContainText('Yours');
    await hers.click();
    await expect(page.getByText(/^This is yours, so you cannot buy it/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buyer terms' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Buy for/ })).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('button', { name: /^Ski and snowboard \(1\)/ }).click();
    await page.getByRole('button', { name: 'Show results' }).click();
    await expect(card).toHaveCount(0);
    await expect(hers).toBeVisible();
    await page.getByRole('button', { name: 'Filters (1)' }).click();
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(card).toBeVisible();
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);

    // Search and filters, the same as the website's.
    const search = page.getByLabel('Search the shop');
    await search.fill('qqxxqqxxqq');
    await expect(page.getByText(/We don’t have that right now/)).toBeVisible();
    await search.fill('camping stoves');
    await expect(card).toBeVisible();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('button', { name: /^Good/ }).click();
    await page.getByLabel('To', { exact: true }).fill('10');
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: 'Show results' }).click();
    await expect(page.getByText('Nothing fits all of that.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear all filters' }).click();
    await expect(card).toBeVisible();

    await card.click();
    await expect(page.getByRole('heading', { name: 'Camping stove' })).toBeVisible();
    await expect(page.getByText('Good. One dented corner.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buy for $55' })).toBeVisible();
    await expect(page.getByText(/Collect it from us in Nelson/)).toBeVisible();
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await page.getByRole('button', { name: 'Buyer terms' }).click();
    await expect(page.getByRole('heading', { name: 'Buyer terms' })).toBeVisible();
    await expect(page.getByText(/You buy from the person who owns the thing/)).toBeVisible();
    // The thing underneath has a Close of its own.
    await page.getByRole('button', { name: 'Close' }).last().click();
    await expect(page.getByRole('heading', { name: 'Buyer terms' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('heading', { name: 'Shop' })).toBeVisible();
  } finally {
    await withdrawItem(jordan, stove!.id);
  }
});
