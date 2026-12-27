/** Where a phone gets the app: its store once the app is there, and until then our page about it. */
export function appAddress(
  userAgent: string,
  stores: { appStore?: string; playStore?: string },
): string {
  if (/android/i.test(userAgent)) return stores.playStore ?? '/get-the-app?phone=android';
  if (/iphone|ipad|ipod/i.test(userAgent)) return stores.appStore ?? '/get-the-app';
  // A computer, or an iPad that says it is a Mac.
  return '/get-the-app';
}
