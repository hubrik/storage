import * as WebBrowser from 'expo-web-browser';

/** Opens a Stripe page in the in-app browser; resolves when the person closes it. */
export async function openStripe(url: string) {
  await WebBrowser.openBrowserAsync(url, { dismissButtonStyle: 'done' });
}
