// Talking to eBay for a customer who connected their own account: signing in, and the calls that put a
// thing up for sale there. Sandbox only unless EBAY_ALLOW_PRODUCTION=yes. Locally EBAY_API_URL points
// at a stand-in (packages/api/integration/ebay-stand-in.ts).
import {
  conditionFor,
  EBAY_SITE,
  type OwnListing,
  type OwnOrder,
  ownItemBody,
  ownOfferBody,
  PAYMENT_RULES,
  placeBody,
  placeKey,
  type Question,
  questionsFrom,
  RETURN_RULES,
  salesFrom,
  shippingRules,
  type Ways,
} from './own-ebay-mapping.ts';
import { requireEnv } from './http.ts';

const SCOPE = 'https://api.ebay.com/oauth/api_scope';
const SCOPES = [
  SCOPE,
  `${SCOPE}/sell.inventory`,
  `${SCOPE}/sell.account`,
  `${SCOPE}/sell.fulfillment.readonly`,
  `${SCOPE}/commerce.identity.readonly`,
].join(' ');

/** Something the person can read. `reconnect`: eBay does not let us in any more. */
export class OwnEbayError extends Error {
  constructor(
    message: string,
    readonly reconnect = false,
    readonly status = 0,
  ) {
    super(message);
  }
}

export const ownEbayConfigured = () =>
  ['EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET', 'EBAY_RUNAME'].every((k) => !!Deno.env.get(k));

function apiBase(): string {
  const base = (Deno.env.get('EBAY_API_URL') || 'https://api.sandbox.ebay.com').replace(/\/$/, '');
  if (/^https:\/\/api\.ebay\.com/.test(base) && Deno.env.get('EBAY_ALLOW_PRODUCTION') !== 'yes')
    throw new Error('Refusing the production eBay API without EBAY_ALLOW_PRODUCTION=yes');
  return base;
}
/** A few of eBay's services answer at an address of their own. */
const hostOf = (name: 'apiz' | 'apim') => apiBase().replace(/^https:\/\/api\./, `https://${name}.`);

/** eBay's page where they sign in and say yes. */
export function consentUrl(state: string): string {
  const url = new URL(
    `${(Deno.env.get('EBAY_AUTH_URL') || apiBase().replace('//api.', '//auth.')).replace(/\/$/, '')}/oauth2/authorize`,
  );
  url.search = new URLSearchParams({
    client_id: requireEnv('EBAY_CLIENT_ID'),
    redirect_uri: requireEnv('EBAY_RUNAME'),
    response_type: 'code',
    scope: SCOPES,
    state,
    // On a shared computer someone else may be signed in to eBay.
    prompt: 'login',
  })
    .toString()
    // eBay's own examples have %20 between the scopes.
    .replace(/\+/g, '%20');
  return url.toString();
}

async function tokenCall(path: string, body: Record<string, string>) {
  const key = btoa(`${requireEnv('EBAY_CLIENT_ID')}:${requireEnv('EBAY_CLIENT_SECRET')}`);
  const res = await fetch(`${apiBase()}/identity/v1/oauth2/token${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: `Basic ${key}`,
    },
    body: new URLSearchParams(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    error?: string;
  };
  return { ok: res.ok, status: res.status, data };
}

/** What eBay sent back with them, for what lets us in from now on. */
export async function tokensFor(code: string) {
  const { ok, status, data } = await tokenCall('', {
    grant_type: 'authorization_code',
    code,
    redirect_uri: requireEnv('EBAY_RUNAME'),
  });
  if (!ok || !data.access_token || !data.refresh_token) {
    console.error('own eBay: sign-in failed', status, data.error);
    throw new OwnEbayError('eBay did not finish signing you in. Try again.');
  }
  return { access: data.access_token, refresh: data.refresh_token };
}

export async function accessWith(refresh: string): Promise<string> {
  const { ok, status, data } = await tokenCall('', {
    grant_type: 'refresh_token',
    refresh_token: refresh,
    scope: SCOPES,
  });
  if (ok && data.access_token) return data.access_token;
  if (data.error === 'invalid_grant')
    throw new OwnEbayError('eBay needs you to connect again.', true);
  throw new Error(`eBay sign-in failed (${status} ${data.error ?? ''})`);
}

/** For what is not about one person, such as the key a message is signed with. */
export async function appAccess(): Promise<string> {
  const { data, status } = await tokenCall('', { grant_type: 'client_credentials', scope: SCOPE });
  if (!data.access_token) throw new Error(`eBay gave us no way in (${status})`);
  return data.access_token;
}

/** The key that eBay signs its messages with. Null when it has none by that name. */
export async function publicKey(access: string, kid: string): Promise<string | null> {
  const res = await fetch(`${apiBase()}/commerce/notification/v1/public_key/${kid}`, {
    headers: { authorization: `Bearer ${access}`, accept: 'application/json' },
  });
  if (res.status === 400 || res.status === 404) return null;
  const { key } = (await res.json().catch(() => ({}))) as { key?: string };
  if (!res.ok || !key) throw new Error(`eBay gave no key (${res.status})`);
  // It comes on one line, which is not how a key is written.
  const inside = key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return `-----BEGIN PUBLIC KEY-----\n${inside.match(/.{1,64}/g)!.join('\n')}\n-----END PUBLIC KEY-----\n`;
}

/** Tells eBay that we do not need it any more. */
export async function giveBack(refresh: string) {
  await tokenCall('/revoke', { token: refresh, token_type_hint: 'refresh_token' });
}

type EbayErrors = { errors?: { message?: string; longMessage?: string; errorId?: number }[] };

/** eBay as one person sees it. */
export function ebayOf(access: string) {
  async function call<T>(method: string, path: string, body?: unknown, base = apiBase()) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${access}`,
        accept: 'application/json',
        'X-EBAY-C-MARKETPLACE-ID': EBAY_SITE,
        ...(body !== undefined && {
          'content-type': 'application/json',
          'content-language': 'en-CA',
        }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: T & EbayErrors;
    try {
      data = (text ? JSON.parse(text) : {}) as T & EbayErrors;
    } catch {
      throw new Error(`eBay answered ${res.status} with something unreadable`);
    }
    if (res.ok) return data;
    const e = data.errors?.[0];
    console.error('own eBay', method, path.split('?')[0], res.status, e?.errorId, e?.message);
    if (res.status >= 500)
      throw new OwnEbayError('eBay is not answering now. Try again in a few minutes.', false, 500);
    throw new OwnEbayError(
      `eBay says: ${e?.longMessage ?? e?.message ?? 'that did not work'}`,
      res.status === 401,
      res.status,
    );
  }

  /** The id of the rule with this name, made now if it is not there. */
  async function rule(
    kind: 'fulfillment' | 'payment' | 'return',
    body: { name: string },
  ): Promise<string> {
    const list = `${kind}Policies`;
    const id = `${kind}PolicyId`;
    const there = await call<Record<string, Record<string, string>[] | undefined>>(
      'GET',
      `/sell/account/v1/${kind}_policy?marketplace_id=${EBAY_SITE}`,
    );
    const found = (there[list] as Record<string, string>[] | undefined)?.find(
      (p) => p.name === body.name,
    );
    if (found?.[id]) return found[id];
    const made = await call<Record<string, string>>(
      'POST',
      // eBay's own address for this one ends in a slash.
      `/sell/account/v1/${kind}_policy${kind === 'fulfillment' ? '/' : ''}`,
      body,
    );
    if (!made[id]) throw new Error(`eBay made no ${kind} policy`);
    return made[id];
  }

  async function ownRules(ways: Ways) {
    const { sellerRegistrationCompleted } = await call<{ sellerRegistrationCompleted?: boolean }>(
      'GET',
      '/sell/account/v1/privilege',
    );
    if (sellerRegistrationCompleted === false)
      throw new OwnEbayError(
        'eBay does not know yet where to send your money. Finish setting up selling on ebay.ca, then try again.',
      );
    const { programs } = await call<{ programs?: { programType?: string }[] }>(
      'GET',
      '/sell/account/v1/program/get_opted_in_programs',
    );
    if (!programs?.some((p) => p.programType === 'SELLING_POLICY_MANAGEMENT')) {
      await ebay.optIn();
      throw new OwnEbayError(
        'eBay is still getting your account ready for this. It can take a day. Try again later.',
      );
    }
    const [shipping, payment, returns] = await Promise.all([
      rule('fulfillment', shippingRules(ways)),
      rule('payment', PAYMENT_RULES),
      rule('return', RETURN_RULES),
    ]);
    return { shipping, payment, returns };
  }

  async function place(code: string): Promise<string> {
    const key = placeKey(code);
    try {
      await call('POST', `/sell/inventory/v1/location/${key}`, placeBody(code));
    } catch (e) {
      // It is there from last time.
      if (!(e instanceof OwnEbayError && e.status === 409)) throw e;
    }
    return key;
  }

  let tree: string | undefined;
  async function treeId(): Promise<string> {
    tree ??= (
      await call<{ categoryTreeId?: string }>(
        'GET',
        `/commerce/taxonomy/v1/get_default_category_tree_id?marketplace_id=${EBAY_SITE}`,
      )
    ).categoryTreeId;
    if (!tree) throw new Error('eBay gave no category tree');
    return tree;
  }

  type Offer = { offerId?: string; status?: string; listing?: { listingId?: string } };
  const offers = '/sell/inventory/v1/offer';

  const ebay = {
    async who() {
      const me = await call<{ userId?: string; username?: string }>(
        'GET',
        '/commerce/identity/v1/user/',
        undefined,
        hostOf('apiz'),
      );
      if (!me.userId) throw new Error('eBay did not say who this is');
      return { id: me.userId, name: me.username ?? me.userId };
    },

    /** Lets rules be made on the account. eBay may take a day. Asked twice does no harm. */
    async optIn() {
      try {
        await call('POST', '/sell/account/v1/program/opt_in', {
          programType: 'SELLING_POLICY_MANAGEMENT',
        });
      } catch (e) {
        console.warn('own eBay: opt in', String(e));
      }
    },

    async categories(q: string) {
      const found = await call<{
        categorySuggestions?: {
          category?: { categoryId?: string; categoryName?: string };
          categoryTreeNodeAncestors?: { categoryName?: string }[];
        }[];
      }>(
        'GET',
        `/commerce/taxonomy/v1/category_tree/${await treeId()}/get_category_suggestions?q=${encodeURIComponent(q)}`,
      );
      return (found.categorySuggestions ?? []).slice(0, 5).flatMap((s) => {
        const c = s.category;
        if (!c?.categoryId || !c.categoryName) return [];
        // eBay names the nearest one first.
        const above = (s.categoryTreeNodeAncestors ?? []).flatMap((a) => a.categoryName ?? []);
        return [{ id: c.categoryId, name: c.categoryName, within: above.reverse().join(' › ') }];
      });
    },

    async questions(
      categoryId: string,
      item: { brand: string | null; model: string | null; color: string | null },
    ): Promise<Question[]> {
      const { aspects } = await call<{ aspects?: Parameters<typeof questionsFrom>[0] }>(
        'GET',
        `/commerce/taxonomy/v1/category_tree/${await treeId()}/get_item_aspects_for_category?category_id=${encodeURIComponent(categoryId)}`,
      );
      return questionsFrom(aspects ?? [], item);
    },

    async condition(categoryId: string, ours: string | null): Promise<string> {
      const filter = encodeURIComponent(`categoryIds:{${categoryId}}`);
      const { itemConditionPolicies } = await call<{
        itemConditionPolicies?: {
          categoryId?: string;
          itemConditions?: { conditionId?: string }[];
        }[];
      }>(
        'GET',
        `/sell/metadata/v1/marketplace/${EBAY_SITE}/get_item_condition_policies?filter=${filter}`,
      );
      const policy = itemConditionPolicies?.find((p) => p.categoryId === categoryId);
      const name = conditionFor(
        ours,
        (policy?.itemConditions ?? []).flatMap((c) => c.conditionId ?? []),
      );
      if (!name)
        throw new OwnEbayError(
          'eBay takes only new things in that category. Choose another category.',
        );
      return name;
    },

    /** eBay keeps a copy, so ours stays private. */
    async photo(url: string): Promise<string> {
      const { imageUrl } = await call<{ imageUrl?: string }>(
        'POST',
        '/commerce/media/v1_beta/image/create_image_from_url',
        { imageUrl: url },
        hostOf('apim'),
      );
      if (!imageUrl) throw new Error('eBay kept no photo');
      return imageUrl;
    },

    /** Puts it up for sale, or changes what is there. Safe to repeat after half of it failed. */
    async list(l: OwnListing, postal: string) {
      const [rules, locationKey] = await Promise.all([ownRules(l.ways), place(postal)]);
      await call('PUT', `/sell/inventory/v1/inventory_item/${l.itemId}`, ownItemBody(l));
      const body = ownOfferBody(l, rules, locationKey);
      let offer: Offer | undefined;
      try {
        const there = await call<{ offers?: Offer[] }>(
          'GET',
          `${offers}?sku=${l.itemId}&marketplace_id=${EBAY_SITE}`,
        );
        offer = there.offers?.[0];
      } catch (e) {
        if (!(e instanceof OwnEbayError && e.status === 404)) throw e;
      }
      let offerId = offer?.offerId;
      if (offerId) await call('PUT', `${offers}/${offerId}`, body);
      else offerId = (await call<{ offerId?: string }>('POST', offers, body)).offerId;
      if (!offerId) throw new Error('eBay made no offer');
      const live = offer?.status === 'PUBLISHED' ? offer.listing?.listingId : undefined;
      const listingId =
        live ??
        (await call<{ listingId?: string }>('POST', `${offers}/${offerId}/publish`)).listingId;
      if (!listingId) throw new Error('eBay gave no listing');
      return { offerId, listingId };
    },

    /** Takes it off. Off already is fine. */
    async end(itemId: string) {
      let offer: Offer | undefined;
      try {
        const there = await call<{ offers?: Offer[] }>(
          'GET',
          `${offers}?sku=${itemId}&marketplace_id=${EBAY_SITE}`,
        );
        offer = there.offers?.[0];
      } catch (e) {
        if (!(e instanceof OwnEbayError && e.status === 404)) throw e;
      }
      if (offer?.offerId && offer.status === 'PUBLISHED')
        await call('POST', `${offers}/${offer.offerId}/withdraw`);
    },

    async salesSince(since: Date) {
      const until = new Date();
      const filter = encodeURIComponent(
        `lastmodifieddate:[${since.toISOString()}..${until.toISOString()}]`,
      );
      const sales: ReturnType<typeof salesFrom> = [];
      for (let offset = 0; offset < 1000; offset += 50) {
        const { orders = [] } = await call<{ orders?: OwnOrder[] }>(
          'GET',
          `/sell/fulfillment/v1/order?filter=${filter}&limit=50&offset=${offset}`,
        );
        sales.push(...salesFrom(orders));
        if (orders.length < 50) break;
      }
      return { sales, until };
    },
  };
  return ebay;
}
