import { test } from '@playwright/test';
import { signIn } from './auth';
import { TestAi } from './ai-client';
test('try', async ({ page }) => {
  test.setTimeout(120000);
  const ai = new TestAi('Claude');
  const p = await ai.ask(); console.log(p);
  await page.goto(p); console.log(page.url());
  await signIn(page, 'maya@storage.test', p);
  await page.getByRole('button', { name: /Yes, connect/ }).waitFor();
  await page.screenshot({ path: '/tmp/connect.png', fullPage: true });
  await ai.connect(await ai.answer(page, /Yes/));
  const tools = await ai.tools(); console.log(tools.length, tools.map(t=>t.name).join(' '), JSON.stringify(tools).length);
  for (const n of ['get_account','find_things','list_places','get_pickup','get_delivery','get_money','search_shop','get_team','list_categories']) {
    const r = await ai.call(n); console.log('==', n, r.failed, r.words.slice(0, 1500));
  }
  const all = await ai.call('find_things'); const t = all.data.things;
  for (const x of t.slice(0,2)) { const r = await ai.call('get_thing',{id:x.id}); console.log(r.picture, r.words.slice(0,1500)); }
  await page.goto('/account/ai'); await page.screenshot({ path: '/tmp/ai.png', fullPage: true });
});
