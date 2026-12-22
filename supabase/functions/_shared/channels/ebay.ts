// The eBay channel: Sell Inventory API to list, Fulfillment API to find sales.
// Sandbox only unless EBAY_ALLOW_PRODUCTION=yes. Locally EBAY_API_URL points at a stand-in.
import {
  type Channel,
  ChannelError,
  type ChannelItem,
  type ChannelListing,
  type ChannelOrder,
} from './channel.ts';
import {
  type EbayConfig,
  EBAY_MARKETPLACE,
  inventoryItemBody,
  offerBody,
  ordersFromEbay,
} from './ebay-mapping.ts';

const SCOPES = [
  'https://api.ebay.com/oauth/api_scope',
  'https://api.ebay.com/oauth/api_scope/sell.inventory',
  'https://api.ebay.com/oauth/api_scope/sell.fulfillment',
].join(' ');

function env(name: string, fallback?: string): string {
  const v = Deno.env.get(name) ?? fallback;
  if (!v) throw new Error(`eBay is not set up: missing ${name}`);
  return v;
}

export function ebayConfigured(): boolean {
  return ['EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET', 'EBAY_REFRESH_TOKEN'].every(
    (k) => !!Deno.env.get(k),
  );
}

export function ebayChannel(): Channel {
  const base = env('EBAY_API_URL', 'https://api.sandbox.ebay.com').replace(/\/$/, '');
  if (/^https:\/\/api\.ebay\.com/.test(base) && Deno.env.get('EBAY_ALLOW_PRODUCTION') !== 'yes') {
    throw new Error('Refusing the production eBay API without EBAY_ALLOW_PRODUCTION=yes');
  }
  const itemPage = env(
    'EBAY_ITEM_URL',
    base.includes('sandbox') ? 'https://sandbox.ebay.com/itm' : 'https://www.ebay.ca/itm',
  );
  const config: EbayConfig = {
    categoryId: Deno.env.get('EBAY_CATEGORY_ID') ?? null,
    fulfillmentPolicyId: env('EBAY_FULFILLMENT_POLICY_ID'),
    paymentPolicyId: env('EBAY_PAYMENT_POLICY_ID'),
    returnPolicyId: env('EBAY_RETURN_POLICY_ID'),
    merchantLocationKey: env('EBAY_LOCATION_KEY', 'nelson-unit'),
  };
  let token: { value: string; until: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && token.until > Date.now() + 60_000) return token.value;
    const res = await fetch(`${base}/identity/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Basic ${btoa(`${env('EBAY_CLIENT_ID')}:${env('EBAY_CLIENT_SECRET')}`)}`,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: env('EBAY_REFRESH_TOKEN'),
        scope: SCOPES,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!res.ok || !body.access_token) throw new Error(`eBay sign-in failed (${res.status})`);
    token = { value: body.access_token, until: Date.now() + (body.expires_in ?? 7200) * 1000 };
    return token.value;
  }

  async function call<T>(
    method: string,
    path: string,
    body?: unknown,
    okStatuses = [200, 201, 204],
  ): Promise<{ status: number; data: T }> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await accessToken()}`,
        accept: 'application/json',
        'X-EBAY-C-MARKETPLACE-ID': EBAY_MARKETPLACE,
        ...(body === undefined
          ? {}
          : { 'content-type': 'application/json', 'content-language': 'en-CA' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const data = (text ? JSON.parse(text) : {}) as T & {
      errors?: { message?: string; errorId?: number }[];
    };
    if (!okStatuses.includes(res.status)) {
      const e = data.errors?.[0];
      throw new ChannelError(
        `eBay: ${e?.message ?? `HTTP ${res.status}`}${e?.errorId ? ` (${e.errorId})` : ''}`,
      );
    }
    return { status: res.status, data };
  }

  async function categoryFor(title: string): Promise<string> {
    if (config.categoryId) return config.categoryId;
    const tree = env('EBAY_CATEGORY_TREE_ID', '2');
    const { data } = await call<{ categorySuggestions?: { category?: { categoryId?: string } }[] }>(
      'GET',
      `/commerce/taxonomy/v1/category_tree/${tree}/get_category_suggestions?q=${encodeURIComponent(title)}`,
    );
    const id = data.categorySuggestions?.[0]?.category?.categoryId;
    if (!id)
      throw new ChannelError(
        'eBay suggested no category for this title. Make the title more specific.',
      );
    return id;
  }

  async function existingOffer(sku: string): Promise<string | null> {
    const { data } = await call<{ offers?: { offerId?: string }[] }>(
      'GET',
      `/sell/inventory/v1/offer?sku=${encodeURIComponent(sku)}&marketplace_id=${EBAY_MARKETPLACE}`,
      undefined,
      [200, 404],
    );
    return data.offers?.[0]?.offerId ?? null;
  }

  const listingUrl = (id: string) => `${itemPage}/${id}`;

  async function putItem(item: ChannelItem) {
    if (item.photoUrls.length === 0)
      throw new ChannelError('Needs a listing photo before it can go on eBay.');
    await call('PUT', `/sell/inventory/v1/inventory_item/${item.itemId}`, inventoryItemBody(item));
  }

  return {
    async publish(item, known) {
      await putItem(item);
      const category = await categoryFor(item.title);
      let offerId = known.offerId ?? (await existingOffer(item.itemId));
      if (offerId) {
        await call('PUT', `/sell/inventory/v1/offer/${offerId}`, offerBody(item, config, category));
      } else {
        const { data } = await call<{ offerId: string }>(
          'POST',
          '/sell/inventory/v1/offer',
          offerBody(item, config, category),
        );
        offerId = data.offerId;
      }
      try {
        const { data } = await call<{ listingId: string }>(
          'POST',
          `/sell/inventory/v1/offer/${offerId}/publish`,
        );
        return { externalId: data.listingId, offerId, url: listingUrl(data.listingId) };
      } catch (e) {
        throw new ChannelError((e as Error).message, { offerId });
      }
    },
    async update(item, listing) {
      if (!listing.offerId) return this.publish(item, listing);
      await putItem(item);
      const category = await categoryFor(item.title);
      await call(
        'PUT',
        `/sell/inventory/v1/offer/${listing.offerId}`,
        offerBody(item, config, category),
      );
      return listing;
    },
    async end(listing) {
      if (!listing.offerId) return;
      // 404: the offer or listing is already gone, which is what we want.
      await call(
        'POST',
        `/sell/inventory/v1/offer/${listing.offerId}/withdraw`,
        undefined,
        [200, 204, 404],
      );
    },
    async ordersSince(since) {
      const until = new Date();
      const orders: ChannelOrder[] = [];
      for (let offset = 0; offset < 1000; offset += 50) {
        const filter = `lastmodifieddate:[${since.toISOString()}..${until.toISOString()}]`;
        const { data } = await call<{
          orders?: Parameters<typeof ordersFromEbay>[0];
          total?: number;
        }>(
          'GET',
          `/sell/fulfillment/v1/order?filter=${encodeURIComponent(filter)}&limit=50&offset=${offset}`,
        );
        orders.push(...ordersFromEbay(data.orders ?? []));
        if ((data.orders?.length ?? 0) < 50) break;
      }
      return { orders, until };
    },
  };
}
