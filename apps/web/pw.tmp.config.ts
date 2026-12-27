import base from '/home/user/storage/apps/web/playwright.config';
export default { ...base, testDir: '/home/user/storage/apps/web/e2e', use: { ...base.use, launchOptions: { executablePath: '/opt/pw-browsers/chromium' } } };
