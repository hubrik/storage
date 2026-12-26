// A small stand-in for Apple's App Store Server API, so that the plan bought in the iPhone app can
// be tested without Apple. It answers only the calls the functions make, the way Apple documents
// them. Real purchases are tried in TestFlight.
import { createPublicKey, verify } from 'node:crypto';
import { createServer, type Server } from 'node:http';

/** Of the made-up key in supabase/config.jsonc. */
const PUBLIC_KEY = createPublicKey({
  key: Buffer.from(
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEv5+QtEiSWLQt5M5a0Aa8vWAkkxRhzrhcEkxxBqh+k9HYscQohhh7RblaQHdTrFd7nncWsDA/lgi55VyGychPAA==',
    'base64',
  ),
  format: 'der',
  type: 'spki',
});
const PRODUCT = 'ist.stor.customer.unlimited.monthly';
const DAY = 86_400_000;

type Transaction = {
  transactionId: string;
  originalTransactionId: string;
  bundleId: string;
  productId: string;
  purchaseDate: number;
  expiresDate: number;
  price: number;
  currency: string;
  appAccountToken?: string;
  revocationDate?: number;
  revocationPercentage?: number;
};
type Subscription = {
  where: 'production' | 'sandbox';
  status: 1 | 2 | 3 | 4 | 5;
  renews: boolean;
  /** The last one first. */
  transactions: Transaction[];
};

const base64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** The functions do not check this signature: they only believe what Apple's own server says. */
const signed = (o: unknown) => `${base64url({ alg: 'ES256' })}.${base64url(o)}.c2lnbmVk`;

export class AppleStandIn {
  private server?: Server;
  private readonly subscriptions: Subscription[] = [];
  /** Until the app is in the App Store, Apple knows it only in the sandbox. */
  inAppStore = true;

  async start(port = 55395) {
    this.server = createServer((req, res) => {
      const [status, body] = this.answer(req.url ?? '', req.headers.authorization ?? '');
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '0.0.0.0', resolve));
  }

  async stop() {
    await new Promise((resolve) => this.server?.close(resolve));
  }

  /** Someone buys the plan in the app. Returns the number of the transaction. */
  buy(token: string | undefined, where: Subscription['where'] = 'sandbox', product = PRODUCT) {
    // As long as Apple's, and new in every run.
    const id = `2${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;
    const transaction: Transaction = {
      transactionId: id,
      originalTransactionId: id,
      bundleId: 'ist.stor.customer',
      productId: product,
      purchaseDate: Date.now(),
      expiresDate: Date.now() + 30 * DAY,
      price: 14_990,
      currency: 'CAD',
      ...(token && { appAccountToken: token }),
    };
    this.subscriptions.push({ where, status: 1, renews: true, transactions: [transaction] });
    return id;
  }

  /** A month later. */
  renew(id: string) {
    const s = this.find(id)!;
    const last = s.transactions[0]!;
    s.transactions.unshift({
      ...last,
      transactionId: `${BigInt(last.transactionId) + 1000n}`,
      purchaseDate: last.expiresDate,
      expiresDate: last.expiresDate + 30 * DAY,
    });
  }

  change(id: string, to: Partial<Pick<Subscription, 'status' | 'renews'>>) {
    Object.assign(this.find(id)!, to);
  }

  /** Apple gives the last payment back, or a part of it, and stops the plan. */
  refund(id: string, percentage?: number) {
    const s = this.find(id)!;
    s.status = 5;
    Object.assign(s.transactions[0]!, {
      revocationDate: Date.now(),
      ...(percentage && { revocationPercentage: percentage * 1000 }),
    });
  }

  /** What Apple sends to our webhook. */
  message(id: string, notificationType: string) {
    const transaction = this.find(id)!.transactions[0];
    return {
      signedPayload: signed({
        notificationType,
        version: '2.0',
        data: { signedTransactionInfo: signed(transaction) },
      }),
    };
  }

  private find(id: string) {
    return this.subscriptions.find((s) => s.transactions.some((t) => t.transactionId === id));
  }

  private answer(url: string, authorization: string): [number, unknown] {
    if (!this.allowed(authorization)) return [401, {}];
    const { pathname, searchParams } = new URL(url, 'http://apple');
    const [, where, , version, call, id] = pathname.split('/');
    if (where === 'production' && !this.inAppStore) return [401, {}];
    const s = this.find(id ?? '');
    if (!s || s.where !== where)
      return [404, { errorCode: 4040010, errorMessage: 'Transaction id not found.' }];
    if (version === 'v1' && call === 'subscriptions') {
      const last = s.transactions[0]!;
      const renewal = { autoRenewStatus: s.renews ? 1 : 0, renewalPrice: last.price };
      return [
        200,
        {
          data: [
            {
              lastTransactions: [
                {
                  status: s.status,
                  originalTransactionId: last.originalTransactionId,
                  signedTransactionInfo: signed(last),
                  signedRenewalInfo: signed(renewal),
                },
              ],
            },
          ],
        },
      ];
    }
    if (version === 'v2' && call === 'history' && searchParams.get('sort') === 'DESCENDING')
      return [200, { hasMore: false, signedTransactions: s.transactions.map(signed) }];
    return [404, { errorMessage: 'Not in the stand-in' }];
  }

  private allowed(authorization: string): boolean {
    const [head, body, signature] = authorization.replace('Bearer ', '').split('.');
    if (!head || !body || !signature) return false;
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as Record<string, unknown>;
    return (
      claims.aud === 'appstoreconnect-v1' &&
      claims.bid === 'ist.stor.customer' &&
      verify(
        'sha256',
        Buffer.from(`${head}.${body}`),
        { key: PUBLIC_KEY, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      )
    );
  }
}
