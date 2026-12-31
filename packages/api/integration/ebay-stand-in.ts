// A small stand-in for eBay, so that selling there can be tested without an eBay account: for our own
// (sync-listings), and for customers who connect theirs (own-ebay). It answers only the calls our
// functions make, shaped like eBay's own specifications.
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';

type Offer = {
  offerId: string;
  sku: string;
  body: Record<string, unknown>;
  listingId?: string;
  state: 'UNPUBLISHED' | 'PUBLISHED' | 'ENDED';
};
type Call = { method: string; path: string; body: unknown };

export class EbayStandIn {
  private server?: Server;
  private n = 0;
  readonly calls: Call[] = [];
  readonly items = new Map<string, Record<string, unknown>>();
  readonly offers = new Map<string, Offer>();
  /** Orders getOrders returns. */
  readonly orders: Record<string, unknown>[] = [];
  /** Publishing fails with this eBay error until cleared. */
  publishError: string | null = null;
  /** Whoever signs in on the stand-in's page. */
  seller = { userId: 'stand-in-user', username: 'stand_in_seller' };
  /** Whether this seller may use rules yet. eBay can take a day after opt_in. */
  optedIn = true;
  /** They took back their permission, on eBay. */
  refused = false;
  readonly rules: Record<string, Record<string, unknown>[]> = {
    fulfillment: [],
    payment: [],
    return: [],
  };
  private readonly places = new Set<string>();
  // A new one each time: the function remembers a key by its name.
  private readonly kid = `stand-in-${randomUUID()}`;
  private readonly keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });

  /** A message as eBay sends it, with its signature. */
  signed(message: unknown) {
    const body = JSON.stringify(message);
    const signature = createSign('sha1').update(body).sign(this.keys.privateKey, 'base64');
    const header = { alg: 'ecdsa', kid: this.kid, signature, digest: 'SHA1' };
    return { body, signature: Buffer.from(JSON.stringify(header)).toString('base64') };
  }

  private id(prefix: string) {
    this.n += 1;
    return `${prefix}${Date.now().toString().slice(-7)}${this.n}`;
  }

  async start(port = 55397) {
    this.server = createServer((req, res) => {
      void this.handle(req).then(({ status, body, html }) => {
        if (html) {
          res.writeHead(status, { 'content-type': 'text/html' });
          return res.end(html);
        }
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(body === undefined ? '' : JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '0.0.0.0', resolve));
  }

  async stop() {
    // The functions keep a line open to it.
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  offerFor(sku: string) {
    return [...this.offers.values()].find((o) => o.sku === sku);
  }

  callsTo(method: string, pattern: RegExp) {
    return this.calls.filter((c) => c.method === method && pattern.test(c.path));
  }

  private async handle(
    req: IncomingMessage,
  ): Promise<{ status: number; body?: unknown; html?: string }> {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    const json =
      (req.headers['content-type'] ?? '').includes('json') && raw
        ? (JSON.parse(raw) as Record<string, unknown>)
        : {};
    const method = req.method ?? 'GET';
    const path = url.pathname;
    this.calls.push({ method, path, body: json });
    const err = (status: number, message: string) => ({
      status,
      body: { errors: [{ errorId: 25000, message }] },
    });
    let m: RegExpMatchArray | null;

    // The page where someone lets us into their account. The website's address is where eBay would go back to.
    if (method === 'GET' && path === '/oauth2/authorize') {
      const back = new URL('/ebay', process.env.STAND_IN_SITE_URL ?? 'http://localhost:3000');
      back.search = new URLSearchParams({
        code: 'v^1.1#stand-in-code',
        state: url.searchParams.get('state') ?? '',
      }).toString();
      return {
        status: 200,
        html: `<!doctype html><title>eBay</title><h1>Stand-in for eBay</h1><a href="${back.href.replace(/&/g, '&amp;')}">Agree and continue</a>`,
      };
    }
    if (method === 'POST' && path === '/identity/v1/oauth2/token/revoke') return { status: 200 };
    if (method === 'POST' && path === '/identity/v1/oauth2/token') {
      if (!(req.headers.authorization ?? '').startsWith('Basic '))
        return err(401, 'no client credentials');
      const form = new URLSearchParams(raw);
      if (this.refused && form.get('grant_type') === 'refresh_token')
        return { status: 400, body: { error: 'invalid_grant' } };
      return {
        status: 200,
        body: {
          access_token: 'v^1.1#stand-in',
          expires_in: 7200,
          token_type: 'User Access Token',
          ...(form.get('grant_type') === 'authorization_code' && {
            refresh_token: `v^1.1#refresh-${this.id('')}`,
            refresh_token_expires_in: 47304000,
          }),
        },
      };
    }
    if (!(req.headers.authorization ?? '').startsWith('Bearer '))
      return err(401, 'Invalid access token');

    if (method === 'PUT' && (m = path.match(/^\/sell\/inventory\/v1\/inventory_item\/([^/]+)$/))) {
      if (req.headers['content-language'] !== 'en-CA') return err(400, 'Content-Language required');
      this.items.set(m[1]!, json);
      return { status: 204 };
    }
    if (method === 'GET' && path === '/sell/inventory/v1/offer') {
      const offers = [...this.offers.values()].filter((o) => o.sku === url.searchParams.get('sku'));
      return offers.length
        ? {
            status: 200,
            body: {
              offers: offers.map((o) => ({
                offerId: o.offerId,
                sku: o.sku,
                status: o.state === 'PUBLISHED' ? 'PUBLISHED' : 'UNPUBLISHED',
                ...(o.state === 'PUBLISHED' && {
                  listing: { listingId: o.listingId, listingStatus: 'ACTIVE' },
                }),
              })),
            },
          }
        : err(404, 'No offer');
    }
    if (method === 'POST' && path === '/sell/inventory/v1/offer') {
      const sku = String(json.sku);
      if (this.offerFor(sku)) return err(400, 'Offer entity already exists.');
      const offer: Offer = { offerId: this.id(''), sku, body: json, state: 'UNPUBLISHED' };
      this.offers.set(offer.offerId, offer);
      return { status: 201, body: { offerId: offer.offerId } };
    }
    if (method === 'PUT' && (m = path.match(/^\/sell\/inventory\/v1\/offer\/([^/]+)$/))) {
      const offer = this.offers.get(m[1]!);
      if (!offer) return err(404, 'No offer');
      offer.body = json;
      return { status: 204 };
    }
    if (method === 'POST' && (m = path.match(/^\/sell\/inventory\/v1\/offer\/([^/]+)\/publish$/))) {
      const offer = this.offers.get(m[1]!);
      if (!offer) return err(404, 'No offer');
      if (this.publishError) return err(400, this.publishError);
      offer.listingId ??= this.id('11');
      offer.state = 'PUBLISHED';
      return { status: 200, body: { listingId: offer.listingId } };
    }
    if (
      method === 'POST' &&
      (m = path.match(/^\/sell\/inventory\/v1\/offer\/([^/]+)\/withdraw$/))
    ) {
      const offer = this.offers.get(m[1]!);
      if (!offer) return err(404, 'No offer');
      offer.state = 'ENDED';
      return { status: 200, body: { listingId: offer.listingId } };
    }
    if (method === 'GET' && path === '/sell/fulfillment/v1/order') {
      return { status: 200, body: { orders: this.orders, total: this.orders.length } };
    }
    const own = this.ownAccount(method, path, url, json);
    if (own) return own;
    return err(404, `Stand-in has no ${method} ${path}`);
  }

  /** What is asked only for a customer's own account. */
  private ownAccount(
    method: string,
    path: string,
    url: URL,
    json: Record<string, unknown>,
  ): { status: number; body?: unknown } | null {
    const ok = (body: unknown) => ({ status: 200, body });
    let m: RegExpMatchArray | null;
    if (method === 'GET' && path === '/commerce/identity/v1/user/') return ok(this.seller);
    if (method === 'GET' && path === '/sell/account/v1/privilege')
      return ok({ sellerRegistrationCompleted: true });
    if (method === 'GET' && path === '/sell/account/v1/program/get_opted_in_programs')
      return ok({ programs: this.optedIn ? [{ programType: 'SELLING_POLICY_MANAGEMENT' }] : [] });
    if (method === 'POST' && path === '/sell/account/v1/program/opt_in') return { status: 200 };
    if ((m = path.match(/^\/sell\/account\/v1\/(fulfillment|payment|return)_policy\/?$/))) {
      const kind = m[1]!;
      const rules = this.rules[kind]!;
      if (method === 'GET') return ok({ [`${kind}Policies`]: rules });
      const rule = { ...json, [`${kind}PolicyId`]: this.id('') };
      rules.push(rule);
      return { status: 201, body: rule };
    }
    if (method === 'POST' && (m = path.match(/^\/sell\/inventory\/v1\/location\/([^/]+)$/))) {
      if (this.places.has(m[1]!))
        return { status: 409, body: { errors: [{ errorId: 25803, message: 'Already exists' }] } };
      this.places.add(m[1]!);
      return { status: 204 };
    }
    if (method === 'GET' && path === '/commerce/taxonomy/v1/get_default_category_tree_id')
      return ok({ categoryTreeId: '2', categoryTreeVersion: '1' });
    if (method === 'GET' && path.endsWith('/get_category_suggestions'))
      return ok({
        categorySuggestions: [
          {
            category: { categoryId: '112581', categoryName: 'Lamps' },
            categoryTreeNodeAncestors: [
              { categoryId: '20697', categoryName: 'Lamps, Lighting & Ceiling Fans' },
              { categoryId: '11700', categoryName: 'Home & Garden' },
            ],
          },
          { category: { categoryId: '1217', categoryName: 'Antique Lamps' } },
        ],
      });
    if (method === 'GET' && path.endsWith('/get_item_aspects_for_category'))
      return ok({
        aspects: [
          {
            localizedAspectName: 'Brand',
            aspectConstraint: { aspectRequired: true, aspectMode: 'FREE_TEXT' },
            aspectValues: [{ localizedValue: 'IKEA' }, { localizedValue: 'Unbranded' }],
          },
          {
            localizedAspectName: 'Type',
            aspectConstraint: { aspectRequired: true, aspectMode: 'SELECTION_ONLY' },
            aspectValues: [{ localizedValue: 'Desk Lamp' }, { localizedValue: 'Floor Lamp' }],
          },
          {
            localizedAspectName: 'Material',
            aspectConstraint: { aspectRequired: false, aspectMode: 'FREE_TEXT' },
          },
        ],
      });
    if (method === 'GET' && path.endsWith('/get_item_condition_policies')) {
      const id = url.searchParams.get('filter')?.match(/\d+/)?.[0];
      return ok({
        itemConditionPolicies: [
          {
            categoryTreeId: '2',
            categoryId: id,
            itemConditions: [{ conditionId: '1000' }, { conditionId: '3000' }],
          },
        ],
      });
    }
    if (method === 'POST' && path === '/commerce/media/v1_beta/image/create_image_from_url')
      return {
        status: 201,
        body: { imageUrl: `https://i.ebayimg.com/stand-in/${this.id('')}.jpg` },
      };
    if (method === 'GET' && path === `/commerce/notification/v1/public_key/${this.kid}`) {
      const key = this.keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      return ok({ algorithm: 'ECDSA', digest: 'SHA1', key: key.replace(/\n/g, '') });
    }
    return null;
  }
}
