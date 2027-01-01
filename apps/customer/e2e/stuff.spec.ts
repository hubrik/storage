import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { axe, closeThing, openApp, openPart, part, smallTargets } from './helpers';
import { withPhotos } from './jordan';

const thing = (page: Page, name: RegExp) => page.getByRole('button', { name });

// A request that is still being answered when a test ends would fail the next one.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('search, filters and order work together, and the view is remembered', async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole('button', { name: /^All · [1-9]\d*$/ })).toBeVisible();
  const search = page.getByLabel('Search my stuff');

  // The shop's words for the same thing, a bin by its name, and a slip of the finger.
  await search.fill('bicycle');
  await expect(thing(page, /Kids' bike/)).toBeVisible();
  await expect(thing(page, /Sea kayak/)).toHaveCount(0);
  await search.fill('b21');
  await expect(thing(page, /Stand mixer/)).toBeVisible();
  await expect(thing(page, /Winter tires/)).toHaveCount(0);
  await search.fill('kayack');
  await expect(page.getByText(/^No exact match. Close: 1 of/)).toBeVisible();
  await page.getByRole('button', { name: 'Clear the search' }).click();

  await page.getByRole('button', { name: 'Filter my stuff', exact: true }).click();
  await page.getByRole('button', { name: /^In an oversized spot \(1\)/ }).click();
  await page.getByRole('button', { name: /^Oversized \(1\)/ }).click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Show 1 thing' }).click();
  await expect(thing(page, /Sea kayak/)).toBeVisible();
  await expect(thing(page, /Winter tires/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filter my stuff, 2 on' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await search.fill('tires');
  await expect(page.getByText('Nothing here matches “tires” with these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear the search' }).click();
  await page.getByRole('button', { name: 'Remove filter: Oversized', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Filter my stuff, 1 on' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(thing(page, /Winter tires/)).toBeVisible();

  await page.getByRole('button', { name: /^Sort: / }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('radio', { name: 'Name, A to Z' }).click();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const names = page.getByRole('button', {
    name: /^(Stored|For sale|Coming home|Awaiting pickup) ?\S/,
  });
  await expect(names.filter({ hasText: '4-person tent' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sort: Name, A to Z' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the owner says what kind of thing it is, and finds it by that', async ({ page }) => {
  await openApp(page);
  await thing(page, /Holiday decorations/).click();
  await openPart(page, 'Category');
  await page.getByRole('button', { name: 'Home and decor', exact: true }).click();
  await expect(part(page, 'Category', 'Home and decor')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await openPart(page, 'Brand and model');
  await page.getByLabel('Brand', { exact: true }).fill('Twinkly');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await expect(page.getByText('Saved.')).toBeVisible();
  await closeThing(page);

  await page.getByLabel('Search my stuff').fill('twinkly decor');
  await expect(thing(page, /Holiday decorations/)).toBeVisible();
  await page.getByRole('button', { name: 'Clear the search' }).click();
  await page.getByRole('button', { name: 'Filter my stuff', exact: true }).click();
  await page.getByRole('button', { name: /^Home and decor \(1\)/ }).click();
  await page.getByRole('button', { name: 'Show 1 thing' }).click();
  await thing(page, /Holiday decorations/).click();

  // An emptied brand and a category pressed again are taken off.
  await openPart(page, 'Brand and model');
  await page.getByLabel('Brand', { exact: true }).fill('');
  await openPart(page, 'Category');
  await page.getByRole('button', { name: 'Home and decor', exact: true }).click();
  await closeThing(page);
  await expect(page.getByText('Nothing fits all of that.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(thing(page, /Holiday decorations/)).toBeVisible();
});

test('the owner swipes through the photos and picks the main one', async ({ page }) => {
  const photos = await withPhotos('Box of books');
  try {
    await openApp(page);
    // The button on the photo opens both; the rest of the card, photo and all, opens the thing.
    await page.getByRole('button', { name: 'Look at 2 photos of Box of books' }).click();
    const viewer = page.getByRole('dialog', { name: 'Photos of Box of books' });
    await expect(viewer.getByText('Photo 1 of 2')).toBeVisible();
    await expect(viewer.getByRole('img', { name: /photo 1 of 2/ })).toBeVisible();
    await expect(viewer.getByRole('button', { name: 'Previous photo' })).toBeDisabled();
    // As a swipe does.
    await viewer.getByRole('img', { name: /photo 1 of 2/ }).hover();
    await page.mouse.wheel(390, 0);
    await expect(viewer.getByText('Photo 2 of 2')).toBeVisible();
    await viewer.getByRole('button', { name: 'Previous photo' }).click();
    await expect(viewer.getByText('Photo 1 of 2')).toBeVisible();
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await viewer.getByRole('button', { name: 'Close the photos' }).click();
    await expect(viewer).toHaveCount(0);
    // On the photo, away from the button (which has the name too, and comes second).
    await thing(page, /Box of books/)
      .first()
      .click({ position: { x: 80, y: 60 } });
    await expect(page.getByRole('heading', { name: 'Box of books' })).toBeVisible();
    await expect(viewer).toHaveCount(0);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Look at 2 photos of Box of books' }).click();
    await viewer.getByRole('button', { name: 'See details' }).click();
    // The name is under the photo, and the close button lies over it.
    const heading = page.getByRole('heading', { name: 'Box of books' });
    const [name, close] = await Promise.all([
      heading.boundingBox(),
      page.getByRole('button', { name: 'Close', exact: true }).boundingBox(),
    ]);
    expect(name!.x).toBeLessThan(30);
    expect(close!.y + close!.height).toBeLessThan(name!.y);
    // Staff's photo stands for it, not the one from the door.
    await expect(page.getByRole('button', { name: 'Main photo of Box of books' })).toBeVisible();
    // Once the photos have loaded, screen readers are told to skip them: the name is next to them.
    await expect(page.locator('img[alt=""]').first()).toBeAttached();
    await expect(page.locator('img:not([alt])')).toHaveCount(0);
    // A small one shows large, and the large one opens all of them there.
    await page.getByRole('button', { name: 'Photo of Box of books', exact: true }).click();
    await page.getByRole('button', { name: 'See all 2 photos of Box of books' }).click();
    await expect(viewer.getByText('Photo 2 of 2')).toBeVisible();
    // It has faded in.
    await expect(viewer).toHaveCSS('opacity', '1');
    expect(await axe(page)).toEqual([]);
    await viewer.getByRole('button', { name: 'Use as the main photo' }).click();
    await expect(page.getByText('This is the main photo now.')).toBeVisible();
    expect(await photos.main()).toEqual([{ kind: 'door_verification' }]);
  } finally {
    await photos.remove();
  }
});

test('three hundred things stay quick to search', async ({ page }) => {
  await page.route('**/rest/v1/items*', async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return route.fulfill({ response });
    const first = body[0] as object;
    const many = Array.from({ length: 300 }, (_, i) => ({
      ...first,
      id: randomUUID(),
      title: `${['Lamp', 'Box of books', 'Ski boots', 'Blue chair'][i % 4]} ${i + 1}`,
      status: 'stored',
      location: { id: randomUUID(), name: `B-${1 + (i % 40)}`, kind: 'bin', owner_id: null },
      photos: [],
    }));
    return route.fulfill({ response, json: many });
  });
  await openApp(page);
  await expect(page.getByRole('button', { name: 'All · 300' })).toBeVisible();
  const search = page.getByLabel('Search my stuff');
  const start = Date.now();
  await search.pressSequentially('blue chair 300');
  await expect(page.getByText('1 of 300 things')).toBeVisible();
  // Fourteen letters. Loose, because this is the slower development build.
  expect(Date.now() - start).toBeLessThan(5000);
  await expect(thing(page, /Blue chair 300/)).toBeVisible();
});

test('someone with nothing stored is shown how to start', async ({ page }) => {
  await page.route('**/rest/v1/items*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: [] });
  });
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Store your stuff' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByRole('heading', { name: 'Camera' })).toBeVisible();
  await page.getByRole('tab', { name: 'Stuff', exact: true }).click();
  await page.getByRole('button', { name: 'Book a pickup' }).click();
  await expect(page.getByRole('heading', { name: /Book a pickup|Your pickup/ })).toBeVisible();
});
