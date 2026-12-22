import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { STAFF_STATE } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };
const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
  auth: { persistSession: false },
});

test.describe('listings in the back office', () => {
  let bikeId = '';
  test.beforeAll(async () => {
    const { data } = await svc.from('items').select('id').eq('title', "Kids' bike").single();
    bikeId = data!.id;
  });
  test.afterAll(async () => {
    await svc.from('listings').delete().eq('item_id', bikeId).eq('channel', 'ebay');
    await svc
      .from('listings')
      .update({ status: 'pending', url: null, synced_version: null })
      .eq('item_id', bikeId)
      .eq('channel', 'facebook');
  });

  test('a sync failure shows with its reason and a retry button; staff post on Facebook', async ({
    browser,
  }) => {
    const reason = `eBay: The item specific Brand is missing (${Date.now()})`;
    await svc.from('listings').delete().eq('item_id', bikeId).eq('channel', 'ebay');
    await svc.from('listings').insert({
      item_id: bikeId,
      channel: 'ebay',
      status: 'failed',
      attempts: 4,
      last_error: reason,
    });

    const context = await browser.newContext({ storageState: STAFF_STATE });
    const page = await context.newPage();
    await page.goto('/admin/listings');
    const problem = page.getByRole('listitem').filter({ hasText: reason });
    await expect(problem).toContainText("eBay: Kids' bike");
    await expect(problem).toContainText('Tried 4 times.');
    await problem.getByRole('button', { name: "Retry eBay listing for Kids' bike" }).click();
    await expect(page.getByRole('listitem').filter({ hasText: reason })).toHaveCount(0);
    await expect(page.getByRole('row', { name: /Kids' bike eBay Syncing/ })).toBeVisible();

    // Facebook: copy the details, post by hand, paste the address back.
    const post = page.getByRole('listitem').filter({ hasText: "Kids' bike · $60" });
    await expect(post.getByRole('button', { name: 'Copy title' })).toBeVisible();
    await post
      .getByLabel("Facebook post address for Kids' bike")
      .fill('https://www.facebook.com/marketplace/item/987');
    await post.getByRole('button', { name: 'Save post address' }).click();
    await expect(page.getByRole('row', { name: /Kids' bike Facebook Live/ })).toBeVisible();
    await context.close();
  });
});
