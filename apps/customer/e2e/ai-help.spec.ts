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
    .getByRole('heading', {
      name: /^(Send photos you choose to Anthropic|May AI sort your things by itself)/,
    })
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
  const choices = async () =>
    (await db.from('profiles').select('ai_allowed, ai_auto, ai_team').single()).data!;

  // AI is switched off for everyone in the test data. Here it is on.
  await page.route('**/rest/v1/rpc/my_sorting*', async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const ask = (await choices()).ai_auto === null;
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
  await expect(page.getByText(/Anthropic, an AI service in the United States/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // Before an answer a photo stays on the phone, and its name is typed.
  await page.goto(`/places/add-things?id=${home}`);
  await expect(question(page)).toBeVisible();
  const choosing = page.waitForEvent('filechooser');
  await button(page, 'Choose photos from this phone').click();
  await (
    await choosing
  ).setFiles({ name: 'lamp.png', mimeType: 'image/png', buffer: await picture(page) });
  const name = page.getByLabel('Name', { exact: true });
  await expect(name).toHaveAttribute('placeholder', 'Type its name');
  expect(await axe(page)).toEqual([]);
  expect(sent).toBe(0);

  // After a yes it is read.
  await button(page, 'Yes, when I ask').click();
  await expect(name).toHaveValue('Floor lamp');
  await expect(question(page)).toHaveCount(0);
  expect(sent).toBe(1);
  expect(await choices()).toEqual({ ai_allowed: true, ai_auto: null, ai_team: null });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'My stuff', exact: true })).toBeVisible();
  // Sorting by itself is another question.
  await expect(question(page)).toBeVisible();
  await button(page, 'No thanks').click();
  await expect(question(page)).toHaveCount(0);
  expect(await choices()).toEqual({ ai_allowed: true, ai_auto: false, ai_team: null });
  await openFromMenu(page, 'Account');
  const choice = (name: RegExp) => page.getByRole('checkbox', { name }).filter({ visible: true });
  await expect(choice(/^When I ask/)).toBeChecked();
  await expect(choice(/^By itself/)).not.toBeChecked();
  await expect(choice(/^At pickups and in storage/)).not.toBeChecked();
  expect(await axe(page)).toEqual([]);
  await choice(/^At pickups and in storage/).click();
  await expect(choice(/^At pickups and in storage/)).toBeChecked();
  await choice(/^When I ask/).click();
  await expect(choice(/^When I ask/)).not.toBeChecked();
  expect(await choices()).toEqual({ ai_allowed: false, ai_auto: false, ai_team: true });

  await page.goto(`/places/add-things?id=${home}`);
  await expect(page.getByText('AI is off. You can turn it on under Account.')).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});
