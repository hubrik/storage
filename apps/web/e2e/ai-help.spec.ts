// Nothing goes to an AI service before the customer says yes, on the website too.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

test('the AI button comes after a yes, and AI can be turned off', async ({ page }) => {
  test.setTimeout(120_000);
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
  const home = randomUUID();
  const kettle = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: kettle, title: 'Old kettle', size: 'small' }]);
  const turn = (on: boolean) =>
    svc.from('settings').update({ photo_suggestions: on }).eq('id', true);

  await turn(true);
  try {
    await signIn(page, email, `/stuff/${kettle}`);
    await page.getByRole('button', { name: 'Change the details' }).click();
    const question = page.getByRole('region', { name: /^Send photos you choose to Anthropic/ });
    const suggest = page.getByRole('button', { name: 'Suggest from the photo' });
    await expect(question).toContainText('Anthropic in the United States');
    await expect(suggest).toHaveCount(0);
    await accessible(page);
    await question.getByRole('button', { name: 'Yes, when I ask' }).click();
    await expect(suggest).toBeVisible();
    await expect(question).toHaveCount(0);

    await page.goto('/account');
    const setting = page.getByRole('region', { name: 'AI help' });
    const choice = (name: RegExp) => setting.getByRole('checkbox', { name });
    await expect(choice(/^When I ask/)).toBeChecked();
    await expect(choice(/^By itself/)).not.toBeChecked();
    await expect(choice(/^At pickups and in storage/)).not.toBeChecked();
    await accessible(page);
    await choice(/^When I ask/).click();
    await expect(choice(/^When I ask/)).not.toBeChecked();
    await expect
      .poll(
        async () =>
          (await db.from('profiles').select('ai_allowed, ai_auto, ai_team').single()).data,
      )
      .toEqual({ ai_allowed: false, ai_auto: null, ai_team: null });

    await page.goto(`/stuff/${kettle}`);
    await page.getByRole('button', { name: 'Change the details' }).click();
    await expect(page.getByText('AI is off. You can turn it on under Account.')).toBeVisible();
    await expect(suggest).toHaveCount(0);
  } finally {
    await turn(false);
  }
});
