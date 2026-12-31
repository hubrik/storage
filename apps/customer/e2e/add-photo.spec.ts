/// <reference types="node" />
// One plus on a thing's page asks where the new photo comes from: the camera or the phone's photos.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { axe, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

test.use({ storageState: { cookies: [], origins: [] } });

/** The screens under the open one stay in the page, hidden. */
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });

test('the plus adds a photo from the camera or from the phone', async ({ page }) => {
  const email = `photo-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Phoebe Photo' },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const home = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: randomUUID(), title: 'Lamp', size: 'small' }]);

  await signInWithCode(page, email);
  await button(page, /Lamp/).click();
  const sheet = page.getByRole('dialog', { name: 'Add a photo' });
  await expect(button(page, 'Take a photo')).toHaveCount(0);

  await button(page, 'Add a photo').click();
  await expect(sheet).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Close').last().click();
  await expect(sheet).toHaveCount(0);

  // A browser asks for a file both times.
  for (const [i, from] of ['Take a photo', 'Choose from your photos'].entries()) {
    await button(page, 'Add a photo').click();
    const choosing = page.waitForEvent('filechooser');
    await button(page, from).click();
    await (
      await choosing
    ).setFiles({ name: 'lamp.png', mimeType: 'image/png', buffer: await page.screenshot() });
    await expect(sheet).toHaveCount(0);
    await expect(button(page, /hoto of Lamp$/)).toHaveCount(i + 1, { timeout: 20_000 });
  }
  await expect(page.getByText('Photo added.')).toBeVisible();
});
