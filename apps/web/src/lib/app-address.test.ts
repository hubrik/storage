import { describe, expect, it } from 'vitest';
import { appAddress } from './app-address';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140.0';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
const stores = { appStore: 'https://apps.apple.com/x', playStore: 'https://play.google.com/x' };

describe('where the QR code leads', () => {
  it('is the store of each phone once the app is there', () => {
    expect(appAddress(IPHONE, stores)).toBe(stores.appStore);
    expect(appAddress(ANDROID, stores)).toBe(stores.playStore);
  });

  it('is our own page until then', () => {
    expect(appAddress(IPHONE, {})).toBe('/get-the-app');
    expect(appAddress(ANDROID, { appStore: stores.appStore })).toBe('/get-the-app?phone=android');
  });

  it('is our own page on anything else', () => {
    expect(appAddress(MAC, stores)).toBe('/get-the-app');
    expect(appAddress('', stores)).toBe('/get-the-app');
  });
});
