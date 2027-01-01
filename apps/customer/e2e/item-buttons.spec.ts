// Nine buttons under a thing's photos. Each opens its part in place of the photos and the buttons.
import { expect, test } from '@playwright/test';
import { axe, openApp, smallTargets } from './helpers';

test('each button opens its part, and Back brings the photos and buttons again', async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true }).filter({ visible: true });
  await openApp(page);
  await page
    .getByRole('button', { name: /4-person tent/ })
    .last()
    .click();
  await expect(button('Add a photo')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  // Three in a row.
  const at = async (name: string) => (await button(name).boundingBox())!;
  expect((await at('Find it')).y).toBe((await at('Label it')).y);
  expect((await at('Tag it')).y).toBeGreaterThan((await at('Find it')).y);

  for (const [name, shows] of [
    ['Find it', /Bin B-14/],
    ['Move it', /^Bring it home: pick a time/],
    ['Label it', /^We label what we store/],
    ['Tag it', /^A note for yourself/],
    ['About it', 'Marks and faults'],
    ['Price it', 'Replacement cost'],
    ['Sell it', /after the 30% selling fee/],
    ['Add Notes', 'Notes for buyers'],
    ['Delete it', /^We have it in storage/],
  ] as const) {
    await button(name).click();
    await expect(page.getByText(shows).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: '4-person tent' })).toBeVisible();
    await expect(button('Add a photo')).toHaveCount(0);
    await expect(button(name)).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(/ /g, '-')}.png` });
    await button('Back').click();
    await expect(button('Add a photo')).toBeVisible();
  }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/grid.png` });
});
