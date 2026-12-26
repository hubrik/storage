// Apple's App Store Server API: how a subscription bought in the iPhone app stands.
// Nothing the app or a message says about a purchase is believed. It only gives us the number of a
// transaction, and Apple is asked about that one over a connection of our own.
// https://developer.apple.com/documentation/appstoreserverapi
import { z } from 'npm:zod@4';
import { requireEnv } from './http.ts';

const BUNDLE_ID = 'ist.stor.customer';
/** As in App Store Connect, and in packages/core/src/home-plan.ts. */
export const PRODUCT_ID = 'ist.stor.customer.unlimited.monthly';

// TestFlight and App Review buy in the sandbox, also when everything else is real.
const HOSTS = {
  production: 'https://api.storekit.apple.com',
  sandbox: 'https://api.storekit-sandbox.apple.com',
};
type Where = keyof typeof HOSTS;

export const isAppleSetUp = () => !!Deno.env.get('APPLE_IAP_KEY');

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const base64url = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const text = new TextEncoder();

/** A short-lived pass, signed with our In-App Purchase key. */
async function token(): Promise<string> {
  // The .p8 file as it is, or only what is between its first and last line.
  const key = await crypto.subtle.importKey(
    'pkcs8',
    bytes(requireEnv('APPLE_IAP_KEY').replace(/-----[^-]+-----|\\n|\s/g, '')),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const now = Math.floor(Date.now() / 1000);
  const part = (o: unknown) => base64url(text.encode(JSON.stringify(o)));
  const head = part({ alg: 'ES256', kid: requireEnv('APPLE_IAP_KEY_ID'), typ: 'JWT' });
  const body = part({
    iss: requireEnv('APPLE_IAP_ISSUER_ID'),
    iat: now,
    exp: now + 300,
    aud: 'appstoreconnect-v1',
    bid: BUNDLE_ID,
  });
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    text.encode(`${head}.${body}`),
  );
  return `${head}.${body}.${base64url(new Uint8Array(signature))}`;
}

/** What is inside something Apple signed. The signature is not checked here. */
export function readSigned(jws: string): unknown {
  const body = jws.split('.')[1];
  if (!body) throw new Error('Not something Apple signed');
  const plain = bytes(body.replaceAll('-', '+').replaceAll('_', '/'));
  return JSON.parse(new TextDecoder().decode(plain));
}

export class AppleError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function get(where: Where, path: string): Promise<unknown> {
  // Only in tests: a stand-in for Apple on this machine.
  const standIn = Deno.env.get('APPLE_API_URL');
  const res = await fetch(`${standIn ? `${standIn}/${where}` : HOSTS[where]}${path}`, {
    headers: { authorization: `Bearer ${await token()}`, accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.text();
  if (!res.ok) throw new AppleError(res.status, `Apple (${where}) ${res.status}: ${body}`);
  return JSON.parse(body);
}

const transactionSchema = z.object({
  transactionId: z.string(),
  originalTransactionId: z.string(),
  bundleId: z.literal(BUNDLE_ID),
  productId: z.string(),
  purchaseDate: z.number(),
  expiresDate: z.number(),
  /** In thousandths. */
  price: z.number().nullish(),
  currency: z.string().nullish(),
  /** The account of ours that was signed in when it was bought. */
  appAccountToken: z.uuid().nullish(),
  revocationDate: z.number().nullish(),
  /** Of the price, in thousandths of a percent. Not there: all of it. */
  revocationPercentage: z.number().nullish(),
});
export type AppleTransaction = z.infer<typeof transactionSchema>;

const renewalSchema = z.object({
  autoRenewStatus: z.number().nullish(),
  renewalPrice: z.number().nullish(),
});

const statusesSchema = z.object({
  data: z.array(
    z.object({
      lastTransactions: z.array(
        z.object({
          status: z.number(),
          signedTransactionInfo: z.string(),
          signedRenewalInfo: z.string(),
        }),
      ),
    }),
  ),
});
const historySchema = z.object({ signedTransactions: z.array(z.string()) });

/** 1 active, 2 expired, 3 payment failed, 4 payment failed but still in the grace period, 5 taken back. */
const STATUS: Record<number, string> = {
  1: 'active',
  2: 'canceled',
  3: 'unpaid',
  4: 'past_due',
  5: 'canceled',
};
const LIVE = ['active', 'past_due'];

export type AppleSubscription = {
  sandbox: boolean;
  status: string;
  cancels: boolean;
  /** In thousandths. */
  price: number;
  last: AppleTransaction;
  /** The last twenty payments. */
  payments: AppleTransaction[];
};

const readTransaction = (jws: string) => transactionSchema.parse(readSigned(jws));

async function subscriptionIn(where: Where, id: string): Promise<AppleSubscription | null> {
  const path = encodeURIComponent(id);
  const statuses = statusesSchema.parse(await get(where, `/inApps/v1/subscriptions/${path}`));
  const [found] = statuses.data
    .flatMap((group) => group.lastTransactions)
    .map((t) => ({
      status: STATUS[t.status] ?? 'canceled',
      last: transactionSchema.safeParse(readSigned(t.signedTransactionInfo)).data,
      renewal: renewalSchema.parse(readSigned(t.signedRenewalInfo)),
    }))
    .flatMap((t) => (t.last?.productId === PRODUCT_ID ? [{ ...t, last: t.last }] : []))
    .sort(
      (a, b) =>
        Number(LIVE.includes(b.status)) - Number(LIVE.includes(a.status)) ||
        b.last.purchaseDate - a.last.purchaseDate,
    );
  if (!found) return null;
  const query = new URLSearchParams({
    productType: 'AUTO_RENEWABLE',
    productId: PRODUCT_ID,
    sort: 'DESCENDING',
  });
  const original = encodeURIComponent(found.last.originalTransactionId);
  const history = historySchema.parse(await get(where, `/inApps/v2/history/${original}?${query}`));
  return {
    sandbox: where === 'sandbox',
    status: found.status,
    cancels: LIVE.includes(found.status) && found.renewal.autoRenewStatus === 0,
    price: found.renewal.renewalPrice ?? found.last.price ?? 0,
    last: found.last,
    payments: history.signedTransactions.map(readTransaction),
  };
}

/** Null when Apple does not know the transaction, or when it is not for our plan. */
export async function appleSubscription(id: string): Promise<AppleSubscription | null> {
  try {
    return await subscriptionIn('production', id);
  } catch (e) {
    // Not a real purchase, or the app is not in the App Store yet: then all are in the sandbox.
    if (!(e instanceof AppleError) || ![401, 404].includes(e.status)) throw e;
  }
  try {
    return await subscriptionIn('sandbox', id);
  } catch (e) {
    if (e instanceof AppleError && e.status === 404) return null;
    throw e;
  }
}
