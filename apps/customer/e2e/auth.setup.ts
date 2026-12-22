import { test as setup } from '@playwright/test';
import { signInWithCode } from './helpers';

export const MAYA_STATE = 'e2e/.auth/maya.json';

// Sign in once through the real email-code flow, and keep the session for the other tests.
setup('sign in as Maya', async ({ page }) => {
  await signInWithCode(page);
  await page.context().storageState({ path: MAYA_STATE });
});
