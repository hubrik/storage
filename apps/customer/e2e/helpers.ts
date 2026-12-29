/// <reference types="node" />
import { execSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { createStorageClient } from '@storage/api';

export const MAILPIT = 'http://127.0.0.1:55324';
export const EMAIL = 'maya@storage.test';

export async function latestCode(email = EMAIL): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    const msg = list.messages.find((m) => m.To.some((t) => t.Address === email));
    if (msg) {
      const body = (await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(body.Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('No sign-in code arrived');
}

/** Tests start signed in (see auth.setup.ts); this opens the app and waits for the gallery. */
export async function openApp(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible({ timeout: 20_000 });
}

/** Clicks the one that can be touched: tabs opened before stay in the page, under the open one. */
export async function onTop(buttons: Locator) {
  await expect(async () => {
    for (const b of await buttons.all()) {
      const reachable = await b.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      if (reachable) return b.click({ timeout: 2_000 });
    }
    throw new Error('None of them can be touched');
  }).toPass({ timeout: 20_000 });
}

/** Closes a thing's screen. Its close button slides away on the way down, so scroll back up first. */
export async function closeThing(page: Page) {
  const close = page.getByRole('button', { name: 'Close', exact: true });
  await expect(async () => {
    await page.mouse.move(195, 500);
    await page.mouse.wheel(0, -5_000);
    await close.click({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

/** Opens something from the menu that slides in from the right. */
export async function openFromMenu(page: Page, name: string) {
  await onTop(page.getByRole('button', { name: 'Menu', exact: true }));
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await menu.getByRole('button', { name, exact: true }).click();
  // It has slid away.
  await expect(page.getByRole('button', { name: 'Close the menu' })).toHaveCount(0);
}

/** The people in most tests said long ago that they are 19 or older. */
async function saidAdult(email: string) {
  const status = JSON.parse(
    execSync('pnpm exec supabase status -o json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ) as { API_URL: string; SECRET_KEY: string };
  const { error } = await createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  })
    .from('profiles')
    .update({ adult_at: new Date().toISOString() })
    .eq('email', email)
    .is('adult_at', null);
  if (error) throw new Error(error.message);
}

export async function signInWithCode(page: Page, email = EMAIL) {
  await saidAdult(email);
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('6-digit code').fill(await latestCode(email));
  await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible({ timeout: 20_000 });
}

/** Every visible control is at least 44 by 44 px (WCAG 2.5.5 target size). */
export async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(
      document.querySelectorAll(
        '[role="button"], [role="radio"], [role="tab"], button, a, input, textarea',
      ),
    )) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.width < 44 || r.height < 44)
        out.push(
          `${el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`,
        );
    }
    return out;
  });
}

export async function axe(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}
