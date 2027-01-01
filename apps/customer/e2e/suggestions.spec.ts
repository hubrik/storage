import { expect, test } from '@playwright/test';
import { axe, openApp, smallTargets } from './helpers';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

// The setting, the photo and the answer are made up here, and nothing is saved, so this leaves the
// test data alone. The function itself is tested in packages/api/integration.
// A request that is still being answered when a test ends would fail the next one.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('a suggestion from the photo fills in the name, notes, price and condition only when used', async ({
  page,
}) => {
  await page.route('**/rest/v1/settings*', async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    if (response.ok() && body && typeof body === 'object' && 'minimum_price_cents' in body)
      await route.fulfill({ response, json: { ...body, photo_suggestions: true } });
    else await route.fulfill({ response });
  });
  await page.route('**/rest/v1/items*', async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      await route.fulfill({ response });
      return;
    }
    const photo = {
      id: '00000000-0000-4000-b000-0000000000aa',
      storage_path: 'none/none.jpg',
      thumb_path: null,
      is_main: false,
      kind: 'intake',
      created_at: '2026-12-01T00:00:00Z',
    };
    await route.fulfill({
      response,
      json: {
        ...body,
        description: '',
        condition: null,
        condition_note: null,
        color: null,
        list_price: null,
        floor_price: null,
        estimated_value: 50000,
        replacement_cost: null,
        photos: [photo],
      },
    });
  });
  await page.route('**/rest/v1/rpc/update_my_item*', (route) =>
    route.fulfill({ status: 200, headers: cors, json: null }),
  );
  let sale: unknown;
  let kind: unknown;
  let again: unknown;
  await page.route('**/rest/v1/rpc/set_my_replacement_cost*', (route) => {
    if (route.request().method() === 'POST') again = route.request().postDataJSON();
    return route.fulfill({ status: 200, headers: cors, json: null });
  });
  await page.route('**/rest/v1/rpc/set_my_item_kind*', (route) => {
    if (route.request().method() === 'POST') kind = route.request().postDataJSON();
    return route.fulfill({ status: 200, headers: cors, json: null });
  });
  await page.route('**/rest/v1/rpc/set_my_sale_details*', (route) => {
    if (route.request().method() === 'POST') sale = route.request().postDataJSON();
    return route.fulfill({ status: 200, headers: cors, json: null });
  });
  await page.route('**/functions/v1/suggest-details', (route) =>
    route.fulfill({
      status: 200,
      headers: cors,
      json: {
        title: 'Yellow sea kayak',
        description: 'Yellow, with two hatches.',
        price: { low: 40000, ask: 60000 },
        replacement: 180000,
        category: { slug: 'outdoors', name: 'Camping, water and sports' },
        brand: 'Necky',
        model: null,
        maybe_brand: null,
        maybe_model: 'Looksha IV',
        color: 'Yellow',
        condition: 'good',
        marks: 'Scuffs along the hull.',
      },
    }),
  );

  await openApp(page);
  await page.getByRole('button', { name: /Sea kayak/ }).click();
  await page.getByRole('button', { name: 'About it', exact: true }).click();
  const name = page.getByLabel('Name', { exact: true });
  await expect(name).toHaveValue(/Sea kayak/);
  const before = await name.inputValue();

  await page.getByRole('button', { name: 'Suggest from the photo' }).click();
  await expect(page.getByText('Might sell for $400 to $600.')).toBeVisible();
  await expect(
    page.getByText('Camping, water and sports · Necky · Yellow · Good condition'),
  ).toBeVisible();
  await expect(page.getByText(/^Maybe Looksha IV\. We could not read that/)).toBeVisible();
  await expect(name).toHaveValue(before);
  await expect(page.getByText('Marks: Scuffs along the hull.')).toBeVisible();
  await expect(page.getByText('Costs about $1,800 to buy again, new.')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  // Until then the estimate shows in grey, and is not saved.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Price it', exact: true }).click();
  const asking = page.getByLabel('Asking price', { exact: true });
  const lowest = page.getByLabel('Lowest price', { exact: true });
  await expect(asking).toHaveValue('');
  await expect(asking).toHaveAttribute('placeholder', '500');
  await expect(lowest).toHaveAttribute('placeholder', '400');
  await expect(page.getByLabel('Replacement cost', { exact: true })).toHaveValue('');
  expect(sale).toBeUndefined();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // The suggestion is here too, and fills in every part.
  await page.getByRole('button', { name: 'Use this' }).click();
  await expect
    .poll(() => sale)
    .toMatchObject({
      p_condition: 'good',
      p_condition_note: 'Scuffs along the hull.',
      p_color: 'Yellow',
      p_asking_price: 60000,
      p_lowest_price: 40000,
    });
  await expect(asking).toHaveValue('600');
  await expect(lowest).toHaveValue('400');
  await expect(page.getByLabel('Replacement cost', { exact: true })).toHaveValue('1800');
  await expect.poll(() => again).toMatchObject({ p_cents: 180000 });
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Add Notes', exact: true }).click();
  await expect(page.getByLabel('Notes for buyers')).toHaveValue('Yellow, with two hatches.');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'About it', exact: true }).click();
  await expect(name).toHaveValue('Yellow sea kayak');
  await expect(page.getByLabel('Colour', { exact: true })).toHaveValue('Yellow');
  await expect(page.getByLabel('Marks and faults')).toHaveValue('Scuffs along the hull.');
  await expect(page.getByRole('button', { name: 'Good', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await expect
    .poll(() => kind)
    .toMatchObject({ p_category: 'outdoors', p_brand: 'Necky', p_model: '' });
  await expect(page.getByLabel('Brand', { exact: true })).toHaveValue('Necky');
  await expect(page.getByLabel('Model', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Sell it', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sell it for $600' })).toBeVisible();
});

// A thing at home whose only photo is from when it was listed, and then one with no photo at all.
for (const { photos, says } of [
  { photos: 1, says: 'Might sell for $20 to $30.' },
  { photos: 0, says: 'Add a photo first. Then we can fill this in from it.' },
])
  test(`the button is there for a thing at home with ${photos} photos`, async ({ page }) => {
    await page.route('**/rest/v1/settings*', async (route) => {
      const response = await route.fetch();
      const body: unknown = await response.json();
      if (response.ok() && body && typeof body === 'object' && 'minimum_price_cents' in body)
        await route.fulfill({ response, json: { ...body, photo_suggestions: true } });
      else await route.fulfill({ response });
    });
    await page.route('**/rest/v1/items*', async (route) => {
      const response = await route.fetch();
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        await route.fulfill({ response });
        return;
      }
      const door = {
        id: '00000000-0000-4000-b000-0000000000ab',
        storage_path: 'none/none.jpg',
        thumb_path: null,
        is_main: false,
        kind: 'door_verification',
        created_at: '2026-12-01T00:00:00Z',
      };
      await route.fulfill({
        response,
        json: {
          ...body,
          in_own_place: true,
          list_price: null,
          floor_price: null,
          replacement_cost: null,
          photos: photos ? [door] : [],
        },
      });
    });
    let sale: unknown;
    for (const name of [
      'update_my_item',
      'set_my_item_kind',
      'set_my_sale_details',
      'set_my_replacement_cost',
    ])
      await page.route(`**/rest/v1/rpc/${name}*`, (route) => {
        if (name === 'set_my_sale_details' && route.request().method() === 'POST')
          sale = route.request().postDataJSON();
        return route.fulfill({ status: 200, headers: cors, json: null });
      });
    await page.route('**/functions/v1/suggest-details', (route) =>
      photos
        ? route.fulfill({
            status: 200,
            headers: cors,
            json: {
              title: 'Set of climbing nuts',
              description: 'Six nuts on a carabiner.',
              price: { low: 2000, ask: 3000 },
              replacement: 9000,
              category: null,
              brand: 'Wild Country',
              model: null,
              maybe_brand: null,
              maybe_model: null,
              color: 'Silver and blue',
              condition: 'good',
              marks: null,
            },
          })
        : route.fulfill({ status: 409, headers: cors, json: { error: says } }),
    );

    await openApp(page);
    await page.getByRole('button', { name: /Sea kayak/ }).click();
    await page.getByRole('button', { name: 'About it', exact: true }).click();
    await page.getByRole('button', { name: 'Suggest from the photo' }).click();
    await expect(page.getByText(says)).toBeVisible();
    expect(await axe(page)).toEqual([]);
    if (!photos) return;
    // What we sell for at least says nothing about a thing at home.
    await expect(page.getByText(/We sell things for/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Use this' }).click();
    await expect(page.getByLabel('Brand', { exact: true })).toHaveValue('Wild Country');
    await expect
      .poll(() => sale)
      .toMatchObject({
        p_condition: 'good',
        p_color: 'Silver and blue',
        p_asking_price: 3000,
        p_lowest_price: 2000,
      });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Price it', exact: true }).click();
    await expect(page.getByLabel('Replacement cost', { exact: true })).toHaveValue('90');
  });
