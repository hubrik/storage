// A small stand-in for eBay's Sell APIs, so sync-listings can be tested without an eBay account.
// It answers only the calls the function makes, shaped like eBay's Inventory API spec.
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

  private id(prefix: string) {
    this.n += 1;
    return `${prefix}${Date.now().toString().slice(-7)}${this.n}`;
  }

  async start(port = 55397) {
    this.server = createServer((req, res) => {
      void this.handle(req).then(({ status, body }) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(body === undefined ? '' : JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '0.0.0.0', resolve));
  }

  async stop() {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  offerFor(sku: string) {
    return [...this.offers.values()].find((o) => o.sku === sku);
  }

  callsTo(method: string, pattern: RegExp) {
    return this.calls.filter((c) => c.method === method && pattern.test(c.path));
  }

  private async handle(req: IncomingMessage): Promise<{ status: number; body?: unknown }> {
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

    if (method === 'POST' && path === '/identity/v1/oauth2/token') {
      if (!(req.headers.authorization ?? '').startsWith('Basic '))
        return err(401, 'no client credentials');
      return {
        status: 200,
        body: { access_token: 'v^1.1#stand-in', expires_in: 7200, token_type: 'User Access Token' },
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
        ? { status: 200, body: { offers: offers.map((o) => ({ offerId: o.offerId, sku: o.sku })) } }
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
    return err(404, `Stand-in has no ${method} ${path}`);
  }
}
