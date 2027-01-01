// A small stand-in for the Stripe API, so the edge functions can be tested without a
// Stripe account. It answers only the calls the functions make, the way Stripe documents them.
import { createServer, type IncomingMessage, type Server } from 'node:http';

export type Card = 'visa' | 'declined' | 'link';
/** Link is a wallet: Stripe gives it no card brand or digits. */
const CARDS: Record<Card, { id: string; last4?: string }> = {
  visa: { id: 'pm_card_visa', last4: '4242' },
  declined: { id: 'pm_card_chargeDeclined', last4: '0002' },
  link: { id: 'pm_link' },
};

type Call = { method: string; path: string; body: Record<string, string>; idempotencyKey?: string };

type PlanSession = {
  id: string;
  object: 'checkout.session';
  mode: 'subscription';
  status: 'open' | 'complete' | 'expired';
  customer: string;
  metadata: Record<string, string>;
  planMetadata: Record<string, string>;
  price: string;
  url: string;
  subscription?: string;
};

type Subscription = {
  id: string;
  object: 'subscription';
  customer: string;
  status: 'active' | 'past_due' | 'canceled';
  metadata: Record<string, string>;
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  ended_at: number | null;
  latest_invoice: string;
  default_payment_method: Card;
  items: { data: { price: { unit_amount: number }; current_period_end: number }[] };
};

type Invoice = {
  id: string;
  object: 'invoice';
  subscription: string;
  amount_paid: number;
  payment_intent: string;
  paid_at: number;
};

export class StripeStandIn {
  private server?: Server;
  private n = 0;
  /** The card the next Checkout setup session saves. */
  nextCard: Card = 'visa';
  /** Connected accounts that have finished onboarding. */
  readonly activeAccounts = new Set<string>();
  readonly calls: Call[] = [];
  /** The setup intent behind the last Checkout session (Stripe's webhook names it). */
  lastSetupIntent = '';
  /** The PaymentIntent made for each statement. */
  readonly paymentIntentFor = new Map<string, string>();
  /** The next payment is made, but we do not hear about it. */
  loseNextAnswer = false;
  private readonly paymentIntents = new Map<string, Record<string, unknown>>();
  private readonly transfers: Record<string, unknown>[] = [];
  private readonly setupCards = new Map<string, Card>();
  /** Storefront Checkout sessions, as created: what a completed-session webhook would carry. */
  readonly paymentSessions: { id: string; amount: number; metadata: Record<string, string> }[] = [];
  private readonly prices: { id: string; lookup_key: string; unit_amount: number }[] = [];
  /** Checkout sessions for the monthly plan. */
  readonly planSessions: PlanSession[] = [];
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly invoices: Invoice[] = [];
  private readonly byKey = new Map<string, { status: number; body: unknown }>();

  private id(prefix: string) {
    this.n += 1;
    return `${prefix}_standin${Date.now().toString(36)}${this.n}`;
  }

  async start(port = 55398) {
    this.server = createServer((req, res) => {
      void this.handle(req).then(({ status, body }) => {
        res.writeHead(status, { 'content-type': 'application/json', 'request-id': this.id('req') });
        res.end(JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '0.0.0.0', resolve));
  }

  async stop() {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  callsTo(method: string, path: string) {
    return this.calls.filter((c) => c.method === method && c.path === path);
  }

  /** Someone pays on the page of this session: its subscription starts, with the next card. */
  payForPlan(sessionId: string): PlanSession {
    const session = this.planSessions.find((s) => s.id === sessionId);
    if (session?.status !== 'open') throw new Error('That page is not open any more');
    const id = this.id('sub');
    this.subscriptions.set(id, {
      id,
      object: 'subscription',
      customer: session.customer,
      status: 'active',
      metadata: session.planMetadata,
      cancel_at_period_end: false,
      cancel_at: null,
      ended_at: null,
      latest_invoice: this.id('in'),
      default_payment_method: this.nextCard,
      items: {
        data: [
          {
            price: this.prices.find((p) => p.id === session.price)!,
            current_period_end: Math.floor(Date.now() / 1000) + 30 * 86_400,
          },
        ],
      },
    });
    this.payPlan(id);
    return Object.assign(session, { status: 'complete' as const, subscription: id });
  }

  /** A month of a plan is paid. Returns the PaymentIntent. */
  payPlan(id: string): string {
    const plan = this.subscriptions.get(id)!;
    const pi = this.id('pi');
    const amount = plan.items.data[0]!.price.unit_amount;
    this.paymentIntents.set(pi, {
      id: pi,
      object: 'payment_intent',
      status: 'succeeded',
      amount,
      customer: plan.customer,
      metadata: {},
      latest_charge: { id: this.id('ch'), object: 'charge', amount_refunded: 0 },
    });
    this.invoices.push({
      id: this.invoices.some((i) => i.id === plan.latest_invoice)
        ? (plan.latest_invoice = this.id('in'))
        : plan.latest_invoice,
      object: 'invoice',
      subscription: id,
      amount_paid: amount,
      payment_intent: pi,
      paid_at: Math.floor(Date.now() / 1000) + this.invoices.length,
    });
    return pi;
  }

  /** So much of a payment went back, in all. */
  refunded(pi: string, amount: number) {
    Object.assign(this.paymentIntents.get(pi)!, {
      latest_charge: { id: this.id('ch'), object: 'charge', amount_refunded: amount },
    });
  }

  /** An invoice as Stripe gives it, with its payments. */
  invoiceOf(pi: string) {
    const invoice = this.invoices.find((i) => i.payment_intent === pi);
    return (
      invoice && {
        id: invoice.id,
        object: 'invoice',
        status: 'paid',
        amount_paid: invoice.amount_paid,
        created: invoice.paid_at,
        status_transitions: { paid_at: invoice.paid_at },
        parent: {
          type: 'subscription_details',
          subscription_details: { subscription: invoice.subscription },
        },
        payments: list([
          { status: 'paid', payment: { type: 'payment_intent', payment_intent: pi } },
        ]),
      }
    );
  }

  /** Something that happens at Stripe by itself, such as a payment that fails. */
  changePlan(id: string, change: Partial<Subscription>): Subscription {
    return Object.assign(this.subscriptions.get(id)!, change);
  }

  private async handle(req: IncomingMessage): Promise<{ status: number; body: unknown }> {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    const body: Record<string, string> = {};
    if (raw && (req.headers['content-type'] ?? '').includes('json')) {
      Object.assign(body, flatten(JSON.parse(raw) as Record<string, unknown>));
    } else {
      for (const [k, v] of new URLSearchParams(raw)) body[k] = v;
    }
    for (const [k, v] of url.searchParams) body[k] = v;
    const idempotencyKey = req.headers['idempotency-key'] as string | undefined;
    const call: Call = { method: req.method ?? 'GET', path: url.pathname, body, idempotencyKey };
    this.calls.push(call);

    const cacheKey = idempotencyKey && `${call.method} ${call.path} ${idempotencyKey}`;
    if (cacheKey && this.byKey.has(cacheKey)) return this.byKey.get(cacheKey)!;
    const result = this.route(call);
    if (this.loseNextAnswer && call.path === '/v1/payment_intents' && call.method === 'POST') {
      this.loseNextAnswer = false;
      // Not kept: Stripe forgets a key after a day.
      return { status: 400, body: { error: { type: 'idempotency_error', message: 'Lost' } } };
    }
    if (cacheKey) this.byKey.set(cacheKey, result);
    return result;
  }

  private route({ method, path, body }: Call): { status: number; body: unknown } {
    const ok = (b: unknown) => ({ status: 200, body: b });
    let m: RegExpMatchArray | null;

    if (method === 'POST' && path === '/v1/customers')
      return ok({ id: this.id('cus'), object: 'customer' });
    if (method === 'POST' && (m = path.match(/^\/v1\/customers\/([^/]+)$/)))
      return ok({ id: m[1], object: 'customer' });

    if (method === 'DELETE' && (m = path.match(/^\/v1\/customers\/([^/]+)$/)))
      return ok({ id: m[1], object: 'customer', deleted: true });

    if (method === 'POST' && path === '/v1/checkout/sessions' && body.mode === 'payment') {
      const id = this.id('cs');
      const metadata: Record<string, string> = {};
      for (const [k, v] of Object.entries(body)) {
        const key = k.match(/^metadata\[(.+)\]$/)?.[1];
        if (key) metadata[key] = v;
      }
      const amount =
        Number(body['line_items[0][price_data][unit_amount]']) +
        Number(body['shipping_options[0][shipping_rate_data][fixed_amount][amount]'] ?? 0);
      this.paymentSessions.push({ id, amount, metadata });
      return ok({
        id,
        object: 'checkout.session',
        mode: 'payment',
        url: `https://checkout.stripe.com/c/pay/${id}`,
      });
    }
    if (method === 'GET' && path === '/v1/prices')
      return ok(list(this.prices.filter((p) => p.lookup_key === body['lookup_keys[0]'])));
    if (method === 'POST' && path === '/v1/prices') {
      const price = {
        id: this.id('price'),
        object: 'price',
        lookup_key: body.lookup_key!,
        unit_amount: Number(body.unit_amount),
      };
      this.prices.push(price);
      return ok(price);
    }
    if (method === 'GET' && path === '/v1/checkout/sessions')
      return ok(
        list(
          this.planSessions.filter(
            (s) => s.customer === body.customer && (!body.status || s.status === body.status),
          ),
        ),
      );
    if (method === 'POST' && path === '/v1/checkout/sessions' && body.mode === 'subscription') {
      const id = this.id('cs');
      const session: PlanSession = {
        id,
        object: 'checkout.session',
        mode: 'subscription',
        status: 'open',
        customer: body.customer!,
        metadata: metadataOf(body),
        planMetadata: metadataOf(body, 'subscription_data[metadata]['),
        price: body['line_items[0][price]']!,
        url: `https://checkout.stripe.com/c/pay/${id}`,
      };
      this.planSessions.push(session);
      return ok(session);
    }
    if (method === 'POST' && (m = path.match(/^\/v1\/checkout\/sessions\/([^/]+)\/expire$/))) {
      const session = this.planSessions.find((s) => s.id === m![1]);
      if (session) return ok(Object.assign(session, { status: 'expired' }));
    }
    if (method === 'GET' && path === '/v1/subscriptions')
      // As at Stripe: those that ended are left out unless asked for.
      return ok(
        list(
          [...this.subscriptions.values()].filter(
            (s) => (!body.customer || s.customer === body.customer) && s.status !== 'canceled',
          ),
        ),
      );
    if ((m = path.match(/^\/v1\/subscriptions\/([^/]+)$/))) {
      const plan = this.subscriptions.get(m[1]!);
      if (plan && method === 'DELETE')
        Object.assign(plan, { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) });
      if (plan && method === 'POST') {
        if (body.cancel_at_period_end)
          plan.cancel_at_period_end = body.cancel_at_period_end === 'true';
        const card = Object.entries(CARDS).find(([, c]) => c.id === body.default_payment_method);
        if (card) plan.default_payment_method = card[0] as Card;
      }
      if (plan)
        return ok({
          ...plan,
          default_payment_method:
            body['expand[0]'] === 'default_payment_method'
              ? paymentMethod(plan.default_payment_method)
              : CARDS[plan.default_payment_method].id,
        });
    }
    if (method === 'GET' && path === '/v1/invoices')
      return ok(
        list(
          this.invoices
            .filter((i) => i.subscription === body.subscription)
            .map((i) => this.invoiceOf(i.payment_intent))
            .reverse(),
        ),
      );
    if (method === 'GET' && path === '/v1/invoice_payments') {
      const invoice = this.invoiceOf(body['payment[payment_intent]']!);
      return ok(list(invoice ? [{ object: 'invoice_payment', invoice }] : []));
    }
    if (method === 'POST' && (m = path.match(/^\/v1\/invoices\/([^/]+)\/pay$/))) {
      const plan = [...this.subscriptions.values()].find((s) => s.latest_invoice === m![1]);
      if (plan?.default_payment_method === 'declined')
        return {
          status: 402,
          body: {
            error: {
              type: 'card_error',
              code: 'card_declined',
              message: 'Your card was declined.',
            },
          },
        };
      if (plan) {
        plan.status = 'active';
        return ok({ id: m[1], object: 'invoice', status: 'paid' });
      }
    }
    if (method === 'POST' && path === '/v1/refunds')
      return ok({
        id: this.id('re'),
        object: 'refund',
        status: 'succeeded',
        payment_intent: body.payment_intent,
        amount: Number(body.amount),
        metadata: metadataOf(body),
        transfer_reversal: body.reverse_transfer === 'true' ? this.id('trr') : null,
      });
    if (method === 'POST' && (m = path.match(/^\/v1\/transfers\/([^/]+)\/reversals$/)))
      return ok({ id: this.id('trr'), object: 'transfer_reversal', transfer: m[1] });

    if (method === 'POST' && path === '/v1/checkout/sessions') {
      const id = this.id('cs');
      const setupIntent = this.id('seti');
      this.setupCards.set(setupIntent, this.nextCard);
      this.lastSetupIntent = setupIntent;
      return ok({
        id,
        object: 'checkout.session',
        mode: body.mode,
        customer: body.customer,
        setup_intent: setupIntent,
        url: `https://checkout.stripe.com/c/pay/${id}`,
      });
    }

    if (method === 'GET' && (m = path.match(/^\/v1\/setup_intents\/([^/]+)$/))) {
      return ok({
        id: m[1],
        object: 'setup_intent',
        status: 'succeeded',
        payment_method: paymentMethod(this.setupCards.get(m[1]!) ?? 'visa'),
      });
    }

    if (method === 'POST' && path === '/v1/payment_intents') {
      const id = this.id('pi');
      const amount = Number(body.amount);
      const metadata = metadataOf(body);
      if (metadata.statement_id) this.paymentIntentFor.set(metadata.statement_id, id);
      if (body.payment_method === CARDS.declined.id) {
        return {
          status: 402,
          body: {
            error: {
              type: 'card_error',
              code: 'card_declined',
              decline_code: 'generic_decline',
              message: 'Your card was declined.',
              payment_intent: {
                id,
                object: 'payment_intent',
                status: 'requires_payment_method',
                amount,
                metadata,
              },
            },
          },
        };
      }
      const destination = body['transfer_data[destination]'];
      const pi = {
        id,
        object: 'payment_intent',
        status: 'succeeded',
        amount,
        amount_received: amount,
        currency: 'cad',
        customer: body.customer,
        metadata,
        ...(destination && {
          latest_charge: {
            id: this.id('ch'),
            object: 'charge',
            amount_refunded: 0,
            transfer: {
              id: this.id('tr'),
              object: 'transfer',
              destination,
              amount: Number(body['transfer_data[amount]']),
              amount_reversed: 0,
            },
          },
        }),
      };
      this.paymentIntents.set(id, pi);
      return ok(pi);
    }
    if (method === 'GET' && path === '/v1/payment_intents')
      return ok(
        list([...this.paymentIntents.values()].filter((pi) => pi.customer === body.customer)),
      );
    if (method === 'GET' && (m = path.match(/^\/v1\/payment_intents\/([^/]+)$/))) {
      const pi = this.paymentIntents.get(m[1]!);
      if (pi) return ok(pi);
    }

    if (method === 'POST' && path === '/v2/core/accounts')
      return ok({ id: this.id('acct'), object: 'v2.core.account' });
    if (method === 'GET' && (m = path.match(/^\/v2\/core\/accounts\/([^/]+)$/))) {
      const status = this.activeAccounts.has(m[1]!) ? 'active' : 'restricted';
      return ok({
        id: m[1],
        object: 'v2.core.account',
        configuration: {
          recipient: { capabilities: { stripe_balance: { stripe_transfers: { status } } } },
        },
      });
    }
    if (method === 'POST' && path === '/v2/core/account_links') {
      // Stripe removed this field in 2026-09-30.endive and refuses a request that sends it.
      if (Object.keys(body).some((k) => k.includes('configurations')))
        return {
          status: 400,
          body: {
            error: {
              code: 'invalid_fields',
              message: "'use_case.account_onboarding.configurations: Unknown field.'",
            },
          },
        };
      return ok({
        object: 'v2.core.account_link',
        account: body.account,
        url: `https://connect.stripe.com/setup/${body.account}`,
      });
    }

    if (method === 'GET' && path === '/v1/transfers') {
      const data = this.transfers.filter(
        (t) => !body.transfer_group || t.transfer_group === body.transfer_group,
      );
      return ok({ object: 'list', data, has_more: false, url: '/v1/transfers' });
    }
    if (method === 'POST' && path === '/v1/transfers') {
      const transfer = {
        id: this.id('tr'),
        object: 'transfer',
        amount: Number(body.amount),
        destination: body.destination,
        transfer_group: body.transfer_group,
      };
      this.transfers.push(transfer);
      return ok(transfer);
    }

    return {
      status: 404,
      body: {
        error: { type: 'invalid_request_error', message: `Stand-in has no ${method} ${path}` },
      },
    };
  }
}

const list = (data: unknown[]) => ({ object: 'list', data, has_more: false });

function paymentMethod(name: Card) {
  const card = CARDS[name];
  return {
    id: card.id,
    object: 'payment_method',
    ...(card.last4
      ? { type: 'card', card: { brand: 'visa', last4: card.last4 } }
      : { type: 'link', link: { email: 'link@storage.test' } }),
  };
}

function metadataOf(body: Record<string, string>, prefix = 'metadata[') {
  return Object.fromEntries(
    Object.entries(body)
      .filter(([k]) => k.startsWith(prefix))
      .map(([k, v]) => [k.slice(prefix.length, -1), v]),
  );
}

function flatten(o: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v && typeof v === 'object') Object.assign(out, flatten(v as Record<string, unknown>, key));
    else out[key] = String(v);
  }
  return out;
}
