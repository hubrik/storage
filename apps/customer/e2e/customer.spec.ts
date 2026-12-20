import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const MAILPIT = 'http://127.0.0.1:55324';
const EMAIL = 'maya@storage.test';

async function latestCode(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    const msg = list.messages.find((m) => m.To.some((t) => t.Address === EMAIL));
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

async function signIn(page: Page) {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  await page.goto('/');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('6-digit code').fill(await latestCode());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Your stuff' })).toBeVisible({ timeout: 20_000 });
}

/** Every visible control is at least 44 by 44 px (WCAG 2.5.5 target size). */
async function smallTargets(page: Page): Promise<string[]> {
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

async function axe(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}

test('Maya sees her own things and her bill; the screens pass contrast and target-size checks', async ({
  page,
}) => {
  await signIn(page);
  await expect(page.getByText('Hi Maya,')).toBeVisible();
  await expect(page.getByText(/to pay/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Sea kayak/ })).toBeVisible();
  // Jordan's things are not here.
  await expect(page.getByText('Camping stove')).toHaveCount(0);

  await page.getByRole('button', { name: /^For sale · / }).click();
  await expect(page.getByRole('button', { name: /Snowboard and bindings/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sea kayak/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^All · / }).click();

  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
});

test('sell an item, change its price, take it off sale', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /4-person tent/ }).click();
  await expect(page.getByRole('heading', { name: '4-person tent' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await page.getByRole('radio', { name: /Sell it/ }).click();
  // A price kept from an earlier sale is offered again; otherwise $50.
  const confirm = page.getByRole('button', { name: /^Sell it for \$/ });
  const start = Number((await confirm.textContent())!.replace(/[^0-9]/g, ''));
  const dollars = (cents: number) =>
    `$${Math.floor(cents / 100)}${cents % 100 ? '.' + String(cents % 100).padStart(2, '0') : ''}`;
  await expect(
    page.getByText(`You get ${dollars(start * 70)} after the 30% selling fee`),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Raise your price by $5' }).click();
  const price = start + 5;
  await expect(
    page.getByText(`You get ${dollars(price * 70)} after the 30% selling fee`),
  ).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: `Sell it for $${price}` }).click();

  await expect(page.getByRole('heading', { name: 'Your stuff' })).toBeVisible();
  const tent = page.getByRole('button', { name: /4-person tent/ });
  await expect(tent).toContainText(`$${price} · for sale`);

  await tent.click();
  await page.getByRole('radio', { name: /Keep it stored/ }).click();
  await page.getByRole('button', { name: 'Take it off sale' }).click();
  await expect(page.getByRole('button', { name: /4-person tent/ })).toContainText('Bin B-14');
});
