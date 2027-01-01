import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test('visitors can read how the shop works, how returns work and how to reach us', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main' }).getByText('How it works').click();
  // It starts with organizing, and with the choice of who does it.
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Organizing');
  await expect(page.getByRole('heading', { level: 3 })).toHaveText([
    'Do it yourself',
    'Have someone come',
    'In our shop',
    'On other sites',
  ]);
  for (const name of ['Storing', 'Pickup and drop-off', 'Selling'])
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByText(/Hosting is by invitation for now/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What the condition means' })).toBeVisible();
  await page.getByRole('link', { name: 'How returns work' }).click();
  await expect(
    page.getByText(/The time starts when you collect it, not when you pay/),
  ).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByText('Contact us').click();
  await expect(page.getByRole('heading', { name: 'Contact us', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Email rik@stor.ist' })).toHaveAttribute(
    'href',
    'mailto:rik@stor.ist',
  );
});

test('visitors can read who is behind it, and what we commit to', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('navigation', { name: 'Main' });
  await main.getByRole('link', { name: 'About us' }).click();
  await expect(page.getByRole('heading', { name: 'The art of keeping things.' })).toBeVisible();
  for (const name of ['Our mission', 'Our vision', 'Our values', 'From the founder'])
    await expect(page.getByRole('heading', { name })).toBeVisible();
  const pages = page.getByRole('navigation', { name: 'Pages about us' });
  for (const [link, title] of [
    ['Sustainability', 'Another winter out of what we already own'],
  ] as const) {
    await pages.getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    await expect(pages.getByRole('link', { name: link })).toHaveAttribute('aria-current', 'page');
    await expect(main.getByRole('link', { name: 'About us' })).toHaveAttribute(
      'aria-current',
      'true',
    );
  }
  await expect(pages.getByRole('link')).toHaveText(['Our mission', 'Sustainability', 'Contact us']);
  // An old link to a page we took down still leads somewhere.
  for (const gone of ['/founder-letter', '/investors']) {
    await page.goto(gone);
    await expect(page).toHaveURL(/\/about$/);
  }
  // The footer leads to both, from any page.
  const footer = page.getByRole('contentinfo').getByRole('list', { name: 'About' });
  for (const [link, path] of [
    ['About us', '/about'],
    ['Sustainability', '/sustainability'],
  ] as const)
    await expect(footer.getByRole('link', { name: link })).toHaveAttribute('href', path);
});

test('visitors can read the agreement and privacy policy, and see how to delete an account', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Storage agreement' }).click();
  await expect(page.getByRole('heading', { name: 'Storage agreement', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What we cannot take' })).toBeVisible();

  await page.getByRole('link', { name: 'Buyer terms' }).click();
  await expect(page.getByRole('heading', { name: 'Buyer terms', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'If its owner sends it' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'If a host has it' })).toBeVisible();

  await page.getByRole('link', { name: 'Privacy policy' }).click();
  await expect(page.getByRole('heading', { name: 'Privacy policy', level: 1 })).toBeVisible();

  await page.getByRole('link', { name: 'Delete your account' }).first().click();
  await expect(page.getByRole('heading', { name: 'Delete your STOR.IST account' })).toBeVisible();
  // An address with no account gets the same answer as one that has it.
  await page.getByLabel('The email you use for STOR.IST').fill(`nobody-${Date.now()}@storage.test`);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
});
