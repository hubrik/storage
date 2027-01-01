// Saving the card that a pickup or a delivery needs first.
import { getMyCard, startCardSetup } from '@storage/api';
import { openStripe } from './stripe';
import { supabase } from './supabase';

/** Opens Stripe's page. Afterwards: is the card still missing? */
export async function addCard(ownerId: string): Promise<boolean> {
  await openStripe(await startCardSetup(supabase));
  // Stripe tells us about the card a moment after its page closes.
  let missing = !(await getMyCard(supabase, ownerId));
  for (let i = 0; missing && i < 4; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    missing = !(await getMyCard(supabase, ownerId));
  }
  return missing;
}

export const NO_CARD_YET =
  'We have no card from you yet. If you just added one, come back to this page in a minute.';
