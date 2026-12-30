// A customer's own eBay account: connecting it, and putting things at home up for sale there from here.
// The sale is theirs. eBay pays them, and they mail it or hand it over.
import { formatCents } from '@storage/core';
import { z } from 'zod';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

/** The site in `marketplaces` that can be connected. */
export const EBAY = 'ebay';

const accountSchema = z.object({
  username: z.string(),
  postal_code: z.string().nullable(),
  must_reconnect: z.boolean(),
});
const listingSchema = z.object({
  listing_id: z.string(),
  price_cents: z.number().int(),
  mail_cents: z.number().int().nullable(),
  pickup: z.boolean(),
  state: z.enum(['live', 'ending', 'ended', 'sold']),
  error: z.string().nullable(),
});
export type OwnEbayAccount = z.infer<typeof accountSchema>;
export type OwnEbayListing = z.infer<typeof listingSchema>;

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

/** Whether eBay can be connected at all, and the account that is. */
export async function getOwnEbay(
  db: StorageClient,
): Promise<{ possible: boolean; account: OwnEbayAccount | null }> {
  const [site, account] = await Promise.all([
    db
      .from('marketplaces')
      .select('can_connect')
      .eq('slug', EBAY)
      .eq('is_active', true)
      .maybeSingle(),
    db.from('own_ebay_accounts').select('username, postal_code, must_reconnect').maybeSingle(),
  ]);
  check(site.error ?? account.error);
  return {
    possible: site.data?.can_connect ?? false,
    account: accountSchema.nullable().parse(account.data),
  };
}

/** The thing on eBay, put there from here: live, or on its way off. Null when it is not there. */
export async function getOwnEbayListing(
  db: StorageClient,
  itemId: string,
): Promise<OwnEbayListing | null> {
  const { data, error } = await db
    .from('own_ebay_listings')
    .select('listing_id, price_cents, mail_cents, pickup, state, error')
    .eq('item_id', itemId)
    .in('state', ['live', 'ending'])
    .maybeSingle();
  check(error);
  return listingSchema.nullable().parse(data);
}

/** eBay's page to sign in on. It comes back to /ebay on the website, which hands an app its answer. */
export async function connectOwnEbay(db: StorageClient, from: 'app' | 'web'): Promise<string> {
  const { url } = z
    .object({ url: z.url() })
    .parse(await invoke(db, 'own-ebay', { action: 'start', from }));
  return url;
}

/** They came back from it. Returns the name of the account. */
export async function finishOwnEbay(db: StorageClient, came: { code: string; state: string }) {
  const { username } = z
    .object({ username: z.string() })
    .parse(await invoke(db, 'own-ebay', { action: 'finish', ...came }));
  return username;
}

/** What is on eBay stays there. */
export async function disconnectOwnEbay(db: StorageClient) {
  await invoke(db, 'own-ebay', { action: 'disconnect' });
}

const categorySchema = z.object({ id: z.string(), name: z.string(), within: z.string() });
export type EbayCategory = z.infer<typeof categorySchema>;
/** eBay's categories that fit these words, the best first. */
export async function ebayCategories(
  db: StorageClient,
  itemId: string,
  query: string,
): Promise<EbayCategory[]> {
  return z
    .object({ categories: z.array(categorySchema) })
    .parse(await invoke(db, 'own-ebay', { action: 'categories', item_id: itemId, query }))
    .categories;
}

const questionSchema = z.object({
  name: z.string(),
  answer: z.string(),
  options: z.array(z.string()),
  /** Anything may be typed. If not, it is one of the options. */
  free: z.boolean(),
});
export type EbayQuestion = z.infer<typeof questionSchema>;
/** What eBay has to know in that category, with our guesses. */
export async function ebayQuestions(
  db: StorageClient,
  itemId: string,
  categoryId: string,
): Promise<EbayQuestion[]> {
  return z.object({ questions: z.array(questionSchema) }).parse(
    await invoke(db, 'own-ebay', {
      action: 'questions',
      item_id: itemId,
      category_id: categoryId,
    }),
  ).questions;
}

/** Where it goes on eBay and what eBay asks there: in the category that fits best, unless one is chosen. */
export async function ebayChoices(
  db: StorageClient,
  itemId: string,
  query: string,
): Promise<EbayChoices> {
  const categories = await ebayCategories(db, itemId, query);
  const best = categories[0];
  if (!best) throw new ActionError('eBay has no category for that. Say in other words what it is.');
  return { categories, questions: await ebayQuestions(db, itemId, best.id) };
}
export type EbayChoices = { categories: EbayCategory[]; questions: EbayQuestion[] };

export type ForEbay = {
  title: string;
  description: string;
  /** Cents, CAD. */
  price: number;
  /** What the buyer pays for mailing, or null when it is not mailed. */
  mail: number | null;
  pickup: boolean;
  postalCode: string;
  categoryId: string;
  answers: Record<string, string>;
};
/** Puts it up for sale on their eBay, or changes what is there. */
export async function listOnOwnEbay(db: StorageClient, itemId: string, given: ForEbay) {
  const { postalCode, categoryId, ...rest } = given;
  const { listing_id } = z.object({ listing_id: z.string() }).parse(
    await invoke(db, 'own-ebay', {
      action: 'list',
      item_id: itemId,
      ...rest,
      postal_code: postalCode,
      category_id: categoryId,
    }),
  );
  return listing_id;
}

export async function takeOffOwnEbay(db: StorageClient, itemId: string) {
  await invoke(db, 'own-ebay', { action: 'end', item_id: itemId });
}

/** The page buyers see. */
export const ebayPage = (listing: Pick<OwnEbayListing, 'listing_id'>) =>
  `https://www.ebay.ca/itm/${listing.listing_id}`;

/** "$45, plus $15 for mailing, or pickup" */
export function ebayTerms(
  l: Pick<OwnEbayListing, 'price_cents' | 'mail_cents' | 'pickup'>,
): string {
  const mail =
    l.mail_cents === null
      ? null
      : l.mail_cents === 0
        ? 'free mailing'
        : `plus ${formatCents(l.mail_cents)} for mailing`;
  const price = formatCents(l.price_cents);
  if (!mail) return `${price}, pickup only`;
  return `${price}, ${mail}${l.pickup ? ', or pickup' : ''}`;
}
