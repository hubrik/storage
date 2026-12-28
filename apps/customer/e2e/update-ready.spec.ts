import { expect, test, type Page } from '@playwright/test';
import { axe, onTop, openApp, smallTargets } from './helpers';

/** What a phone says once it has a new version. In a browser there never is one. */
const newVersionArrives = (page: Page) =>
  page.evaluate(() => {
    const { ExpoUpdates } = (
      globalThis as unknown as {
        expo: {
          modules: {
            ExpoUpdates: { emit: (name: string, event: unknown) => void };
          };
        };
      }
    ).expo.modules;
    ExpoUpdates.emit('Expo.nativeUpdatesStateChangeEvent', {
      context: {
        isStartupProcedureRunning: false,
        isUpdateAvailable: true,
        isUpdatePending: true,
        isChecking: false,
        isDownloading: false,
        isRestarting: false,
        restartCount: 0,
        sequenceNumber: 1,
        downloadProgress: 1,
      },
    });
  });

test('a new version is offered above the tabs, but not over a form', async ({ page }) => {
  await openApp(page);
  await expect(page.getByLabel('STOR.IST. The art of keeping things.')).toHaveCount(0);
  const update = page.getByRole('button', { name: 'Update now' });
  await expect(update).toHaveCount(0);

  await newVersionArrives(page);
  await expect(page.getByText('Update ready')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await onTop(page.getByRole('tab', { name: 'Add stuff' }));
  await expect(update).toHaveCount(0);
  await onTop(page.getByRole('tab', { name: 'Places' }));
  await update.click();
  // The app cannot start again by itself while developing, so this is what it says when that fails.
  await expect(page.getByText(/Close the app fully and open it again/)).toBeVisible();
});

test('it can wait', async ({ page }) => {
  await openApp(page);
  await newVersionArrives(page);
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Update ready')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Add stuff' }).click();
  await page.getByRole('tab', { name: 'Shop' }).click();
  await expect(page.getByText('Update ready')).toHaveCount(0);
});
