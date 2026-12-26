// What the iPhone app does with a purchase that the App Store hands it. The calls to the App Store
// itself are in the app (plan-store.ios.ts).
import { ActionError } from './pickups';

export type PurchaseResult = { ok: boolean; text: string };

const LATER =
  'Apple took your payment, but we could not check it yet. Your plan starts by itself in a few minutes.';

/**
 * Tells our server about a purchase, and tells the App Store that it is dealt with. When the server
 * cannot be reached it is not: then the App Store hands it to us again next time.
 */
export async function settlePurchase(
  claim: () => Promise<boolean>,
  finish: () => Promise<unknown>,
): Promise<PurchaseResult | null> {
  let live: boolean;
  try {
    live = await claim();
  } catch (e) {
    // Bought with another account of ours: asking again will not change that.
    if (e instanceof ActionError && e.code === '409') {
      await finish();
      return { ok: false, text: e.message };
    }
    return { ok: false, text: LATER };
  }
  await finish();
  // The App Store also hands over old ones.
  return live ? { ok: true, text: 'Thank you. Add as many rooms and things as you like.' } : null;
}

/** Brings back what they bought before: on a new phone, or after they made a new account. */
export async function restorePlan(claims: (() => Promise<boolean>)[]): Promise<PurchaseResult> {
  let problem = 'We found no plan on your Apple Account.';
  for (const claim of claims) {
    try {
      if (await claim()) return { ok: true, text: 'Your plan is back.' };
    } catch (e) {
      if (e instanceof ActionError) problem = e.message;
    }
  }
  return { ok: false, text: problem };
}
