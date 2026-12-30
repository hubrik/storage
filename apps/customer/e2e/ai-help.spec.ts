/// <reference types="node" />
// Nothing goes to an AI service before the customer says yes.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  createStorageClient,
  getLegalDocument,
} from '@storage/api';
import { axe, openFromMenu, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

test.use({ storageState: { cookies: [], origins: [] } });

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });
const question = (page: Page) =>
  page
    .getByRole('heading', { name: 'May AI name and sort your things?' })
    .filter({ visible: true });

async function picture(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    canvas.getContext('2d')!.fillRect(0, 0, 800, 600);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  return Buffer.from(base64, 'base64');
}

// A request that is still being answered when a test ends would fail the next one.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('photos go to the AI after a yes, not before, and it can be turned off', async ({ page }) => {
  const email = `asked-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Ada Asked' },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), own_places: true })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const home = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: randomUUID(), title: 'Old kettle', size: 'small' }]);
  const answer = async () =>
    (await db.from('profiles').select('ai_allowed').single()).data?.ai_allowed;

  // AI is switched off for everyone in the test data. Here it is on.
  await page.route('**/rest/v1/rpc/my_sorting*', async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const ask = (await answer()) === null;
    await route.fulfill({ response, json: { ...(await response.json()), ask } });
  });
  let sent = 0;
  await page.route('**/functions/v1/list-pickup-photo', (route) => {
    if (route.request().method() === 'POST') sent += 1;
    return route.fulfill({
      status: 200,
      headers: cors,
      json: {
        things: [{ title: 'Floor lamp', size: 'medium', sure: true, booked_id: null, box: null }],
      },
    });
  });

  await signInWithCode(page, email);
  await expect(question(page)).toBeVisible();
  await expect(page.getByText(/Anthropic in the United States/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // Before an answer a photo stays on the phone, and its name is typed.
  await page.goto(`/places/add-things?id=${home}`);
  await expect(question(page)).toBeVisible();
  // "Open camera" opens the phone's own camera, which a browser asks for as a file.
  const choosing = page.waitForEvent('filechooser');
  await button(page, 'Open camera').click();
  await (
    await choosing
  ).setFiles({ name: 'lamp.png', mimeType: 'image/png', buffer: await picture(page) });
  const name = page.getByLabel('Name', { exact: true });
  await expect(name).toHaveAttribute('placeholder', 'Type its name');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(sent).toBe(0);

  // After a yes it is read.
  await button(page, 'Yes, use AI').click();
  await expect(name).toHaveValue('Floor lamp');
  await expect(question(page)).toHaveCount(0);
  expect(sent).toBe(1);
  expect(await answer()).toBe(true);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'My stuff', exact: true })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
  await openFromMenu(page, 'Account');
  await expect(page.getByText(/^AI is on\./)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await button(page, 'Turn AI off').click();
  await expect(page.getByText(/^AI is off\. You type/)).toBeVisible();
  expect(await answer()).toBe(false);

  await page.goto(`/places/add-things?id=${home}`);
  await expect(page.getByText('AI is off. You can turn it on under Account.')).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});
