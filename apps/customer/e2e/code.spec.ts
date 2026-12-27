import { expect, test } from '@playwright/test';
import { axe, smallTargets } from './helpers';

test.use({
  storageState: { cookies: [], origins: [] },
  permissions: ['clipboard-read', 'clipboard-write'],
});

test('the sign-in code shows as six boxes, and is submitted once it is whole', async ({ page }) => {
  // No email is needed to look at the field.
  await page.route('**/auth/v1/otp*', (route) => route.fulfill({ json: {} }));
  const tried: string[] = [];
  await page.route('**/auth/v1/verify*', (route) => {
    tried.push(route.request().postDataJSON().token);
    return route.fulfill({ status: 403, json: { error_code: 'otp_expired', msg: 'expired' } });
  });
  await page.goto('/');
  await page.getByLabel('Email').fill('someone@storage.test');
  await page.getByRole('button', { name: 'Send me a code' }).click();

  const code = page.getByLabel('6-digit code');
  const box = (n: number) => page.getByTestId(`code-box-${n}`);
  const paste = async (text: string) => {
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    await page.keyboard.press('ControlOrMeta+v');
  };

  // A tap on any box starts the code, and typing fills the boxes in order.
  await box(4).click({ force: true });
  await page.keyboard.type('12x3');
  await expect(box(1)).toHaveText('1');
  await expect(box(3)).toHaveText('3');
  await expect(box(4)).toHaveText('');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  expect(tried).toEqual([]);

  // Pasting works with a space in the code, and replaces what was there.
  await paste('456 789');
  await expect(code).toHaveValue('456789');
  await expect(page.getByText('That code did not work')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  await box(1).click({ force: true });
  await paste('012345');
  await expect(code).toHaveValue('012345');
  await expect(box(6)).toHaveText('5');
  await page.keyboard.type('9');
  await expect(code).toHaveValue('012345');
  await page.keyboard.press('Backspace');
  await expect(box(6)).toHaveText('');
  expect(tried).toEqual(['456789', '012345']);

  // Correcting the last digit tries again.
  await expect(page.getByText('That code did not work')).toBeVisible();
  await page.keyboard.type('6');
  await expect.poll(() => tried).toEqual(['456789', '012345', '012346']);
});
