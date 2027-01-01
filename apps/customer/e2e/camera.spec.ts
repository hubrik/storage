/// <reference types="node" />
// The camera in the tab bar, with a camera that shows what the test holds in front of it.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  createStorageClient,
  getLegalDocument,
  listLabels,
  makeOwnLabels,
} from '@storage/api';
import QRCode from 'qrcode';
import { axe, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

test.use({ storageState: { cookies: [], origins: [] }, permissions: ['camera'] });

/** The screens under the open one stay in the page, hidden. */
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).filter({ visible: true });

type Held = { holdUp: (picture: string | null) => void };

/** The camera shows a drawing, which `holdUp` changes. */
const fakeCamera = (page: Page) =>
  page.addInitScript(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 640;
    const draw = canvas.getContext('2d')!;
    let shown: HTMLImageElement | null = null;
    setInterval(() => {
      draw.fillStyle = '#c9b79c';
      draw.fillRect(0, 0, 480, 640);
      if (shown) draw.drawImage(shown, 90, 170, 300, 300);
    }, 100);
    (window as unknown as Held).holdUp = (picture) => {
      if (!picture) return void (shown = null);
      const image = new Image();
      image.onload = () => (shown = image);
      image.src = picture;
    };
    navigator.mediaDevices.getUserMedia = () => Promise.resolve(canvas.captureStream(10));
  });
async function holdUp(page: Page, text: string | null) {
  const picture = text && (await QRCode.toDataURL(text, { width: 300, margin: 4 }));
  await page.evaluate((p) => (window as unknown as Held).holdUp(p), picture);
}

test('one camera for labels and for new things', async ({ page }) => {
  const email = `cam-${randomUUID()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Cam Era' },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), own_places: true })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const [used, blank] = (await listLabels(db, { batchId: await makeOwnLabels(db, 2) })).map(
    (l) => l.code,
  );
  const [home, bin] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: bin, kind: 'bin', name: 'Bin 1', parentId: home, labelCode: used });

  await fakeCamera(page);
  await signInWithCode(page, email);
  await page.getByRole('tab', { name: 'Camera' }).click();
  const shutter = button(page, 'Take a photo');
  await expect(shutter).toBeEnabled();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  // Photos from the phone are a small choice above the camera.
  const top = async (name: string) => (await button(page, name).boundingBox())!.y;
  expect(await top('Choose photos from this phone')).toBeLessThan(await top('Take a photo'));

  // A code from a shop is only part of the picture. A photo makes a new thing.
  await holdUp(page, 'https://example.com/kettle');
  await page.waitForTimeout(1500);
  await shutter.click();
  await expect(heading(page, 'On the list (1)')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Kettle');
  await expect(heading(page, 'Camera')).toBeVisible();

  // A label that is in use opens what it is on, and the list waits.
  await holdUp(page, `https://stor.ist/l/${used}`);
  await expect(heading(page, 'Bin 1')).toBeVisible();
  await holdUp(page, null);
  await button(page, 'Close').click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Kettle');

  // One that nobody knows says so, in the picture.
  await holdUp(page, 'https://stor.ist/l/ZZZZZZZZ');
  await expect(page.getByText('We do not know that label.')).toBeVisible();

  // A new one goes on something, and Close leads to the camera.
  await holdUp(page, `https://stor.ist/l/${blank}`);
  await expect(heading(page, 'A new label')).toBeVisible();
  await holdUp(page, null);
  await button(page, 'Scan another label').click();
  await expect(heading(page, 'Camera')).toBeVisible();
  await holdUp(page, `https://stor.ist/l/${blank}`);
  await expect(heading(page, 'A new label')).toBeVisible();
  await holdUp(page, null);
  await button(page, 'New').click();
  await button(page, /^Bin /).click();
  await button(page, /^Home/).click();
  await button(page, 'Add the bin').click();
  await expect(heading(page, 'Bin 2')).toBeVisible();
  await button(page, 'Close').click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Kettle');
});
