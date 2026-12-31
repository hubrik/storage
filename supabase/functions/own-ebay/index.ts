// A customer sells on their own eBay account from here. It is their sale: eBay pays them, and they mail
// it or hand it over.
//   start       eBay's page, where they sign in and say yes.
//   finish      They came back from it: their account is connected.
//   disconnect  We forget the account. What is on eBay stays there.
//   categories  eBay's categories that fit a thing.
//   questions   What eBay wants to know in one of them, with our guesses.
//   list        Puts it up for sale, or changes what is there.
//   end         Takes it off.
import { z } from 'npm:zod@4';
import { adminClient, type Caller, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import {
  accessWith,
  consentUrl,
  ebayOf,
  giveBack,
  OwnEbayError,
  ownEbayConfigured,
  tokensFor,
} from '../_shared/own-ebay.ts';
import { postalCode } from '../_shared/own-ebay-mapping.ts';
import { serve } from '../_shared/sentry.ts';

type Db = ReturnType<typeof adminClient>;

const category = z.string().regex(/^\d{1,12}$/, 'Choose a category');
const cents = z.number().int();
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), from: z.enum(['app', 'web']) }),
  z.object({
    action: z.literal('finish'),
    code: z.string().min(1).max(4000),
    state: z.string().min(1).max(200),
  }),
  z.object({ action: z.literal('disconnect') }),
  z.object({
    action: z.literal('categories'),
    item_id: z.uuid(),
    query: z.string().trim().min(1, 'Type what it is').max(200),
  }),
  z.object({ action: z.literal('questions'), item_id: z.uuid(), category_id: category }),
  z.object({
    action: z.literal('list'),
    item_id: z.uuid(),
    title: z
      .string()
      .trim()
      .min(1, 'Give it a title')
      .max(80, 'eBay takes titles of up to 80 letters'),
    description: z
      .string()
      .trim()
      .min(1, 'Describe it for the buyer')
      .max(3500, 'Make the description shorter'),
    price: cents.min(100, 'Ask at least $1').max(10_000_000, 'Type a price of up to $100,000'),
    mail: cents.min(0).max(1_000_000).nullable(),
    pickup: z.boolean(),
    postal_code: z.string(),
    category_id: category,
    answers: z.record(z.string().max(100), z.string().max(200)),
  }),
  z.object({ action: z.literal('end'), item_id: z.uuid() }),
]);
type Body = z.infer<typeof bodySchema>;

const thingSchema = z.object({
  brand: z.string().nullable(),
  model: z.string().nullable(),
  color: z.string().nullable(),
  condition: z.string().nullable(),
  condition_note: z.string().nullable(),
  photos: z.array(z.string()),
});

/** What the database says no to, in words for the person. */
class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function ask(db: Db, name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db.rpc(name, args);
  if (!error) return data;
  if (['22023', '42501', 'P0001', 'P0002'].includes(error.code))
    throw new Refused(error.message, 409);
  throw new Error(`${name}: ${error.message}`);
}

/** The app is sent back to itself by the website, which sees it from the first letter. */
const newState = (from: 'app' | 'web') =>
  `${from}.${Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
async function hashOf(state: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function ebayFor(db: Db, userId: string) {
  const token = (await ask(db, 'own_ebay_token', { p_user: userId })) as string | null;
  if (!token) throw new Refused('Connect your eBay account first.', 409);
  return ebayOf(await accessWith(token));
}

async function finish(db: Db, userId: string, code: string, state: string) {
  const theirs = await ask(db, 'own_ebay_returned', {
    p_user: userId,
    p_state_hash: await hashOf(state),
  });
  if (!theirs)
    throw new Refused('That took too long, or was begun somewhere else. Try again.', 409);
  const tokens = await tokensFor(code);
  const ebay = ebayOf(tokens.access);
  const [me] = await Promise.all([ebay.who(), ebay.optIn()]);
  await ask(db, 'own_ebay_connected', {
    p_user: userId,
    p_ebay_user_id: me.id,
    p_username: me.name,
    p_token: tokens.refresh,
  });
  return { username: me.name };
}

async function list(db: Db, userId: string, b: Extract<Body, { action: 'list' }>) {
  const postal = postalCode(b.postal_code);
  if (!postal) throw new Refused('Type your postal code, such as V1L 4J5.', 400);
  if (b.mail === null && !b.pickup) throw new Refused('Choose how the buyer gets it.', 400);
  const thing = thingSchema.parse(
    await ask(db, 'own_ebay_item', { p_user: userId, p_item_id: b.item_id }),
  );
  if (thing.photos.length === 0) throw new Refused('Add a photo first. eBay needs one.', 409);
  const ebay = await ebayFor(db, userId);

  const signed = await db.storage
    .from('item-photos')
    .createSignedUrls(thing.photos.slice(0, 12), 3600);
  if (signed.error) throw signed.error;
  const [condition, ...photoUrls] = await Promise.all([
    ebay.condition(b.category_id, thing.condition),
    ...signed.data.flatMap((p) => (p.signedUrl ? [ebay.photo(p.signedUrl)] : [])),
  ]);
  const { offerId, listingId } = await ebay.list(
    {
      itemId: b.item_id,
      title: b.title,
      description: b.description,
      price: b.price,
      ways: { mail: b.mail, pickup: b.pickup },
      categoryId: b.category_id,
      answers: b.answers,
      condition,
      conditionNote: thing.condition_note,
      photoUrls,
    },
    postal,
  );
  try {
    await ask(db, 'own_ebay_listed', {
      p_user: userId,
      p_item_id: b.item_id,
      p_offer_id: offerId,
      p_listing_id: listingId,
      p_price: b.price,
      p_mail: b.mail,
      p_pickup: b.pickup,
      p_postal_code: postal,
    });
  } catch (e) {
    // Sold or moved in the meantime. Nobody should buy it now.
    await ebay.end(b.item_id);
    throw e;
  }
  return { listing_id: listingId };
}

async function run(db: Db, caller: Caller, b: Body): Promise<unknown> {
  switch (b.action) {
    case 'start': {
      const state = newState(b.from);
      await ask(db, 'own_ebay_start', { p_user: caller.id, p_state_hash: await hashOf(state) });
      return { url: consentUrl(state) };
    }
    case 'finish':
      return finish(db, caller.id, b.code, b.state);
    case 'disconnect': {
      const token = (await ask(db, 'own_ebay_token', { p_user: caller.id })) as string | null;
      await ask(db, 'own_ebay_forget', { p_user: caller.id });
      // Ours is gone already. Theirs runs out by itself if this fails.
      if (token) await giveBack(token).catch((e) => console.error('own-ebay: revoke', String(e)));
      return { done: true };
    }
    case 'categories':
      await ask(db, 'own_ebay_item', { p_user: caller.id, p_item_id: b.item_id });
      return { categories: await (await ebayFor(db, caller.id)).categories(b.query) };
    case 'questions': {
      const thing = thingSchema.parse(
        await ask(db, 'own_ebay_item', { p_user: caller.id, p_item_id: b.item_id }),
      );
      return { questions: await (await ebayFor(db, caller.id)).questions(b.category_id, thing) };
    }
    case 'list':
      return list(db, caller.id, b);
    case 'end':
      await (await ebayFor(db, caller.id)).end(b.item_id);
      await ask(db, 'own_ebay_ended', { p_user: caller.id, p_item_id: b.item_id });
      return { done: true };
  }
}

serve('own-ebay', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'customer') return errorResponse('Only customers can connect eBay', 403);
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success)
    return errorResponse(body.error.issues[0]?.message ?? 'Something is missing', 400);
  // Letting someone into the account, or out, is for the person.
  if (caller.viaAi && ['start', 'finish', 'disconnect'].includes(body.data.action))
    return errorResponse('Do that yourself, on stor.ist or in the app', 403);
  if (!ownEbayConfigured()) return errorResponse('eBay cannot be connected yet', 503);

  try {
    return json(await run(db, caller, body.data));
  } catch (e) {
    if (e instanceof Refused) return errorResponse(e.message, e.status);
    if (e instanceof OwnEbayError) {
      if (e.reconnect) {
        await db.rpc('own_ebay_must_reconnect', { p_user: caller.id });
        return errorResponse('eBay needs you to connect again.', 409);
      }
      return errorResponse(e.message, 502);
    }
    console.error('own-ebay', body.data.action, e);
    return errorResponse('That did not work with eBay. Try again in a minute.', 502);
  }
});
