// Pure mapping between a customer's thing and the bodies eBay asks for on their own account. No
// imports, so the unit tests in packages/api can run it too. Field names are from eBay's own
// specifications of its Inventory, Account, Taxonomy, Metadata and Fulfillment APIs (December 2026).

export const EBAY_SITE = 'EBAY_CA';
const money = (cents: number) => ({ value: (cents / 100).toFixed(2), currency: 'CAD' });
const CATEGORIES = [{ name: 'ALL_EXCLUDING_MOTORS_VEHICLES' }];

/** How the buyer gets it. mail: what they pay for it, in cents, or null when it is not mailed. */
export type Ways = { mail: number | null; pickup: boolean };

/** The rules eBay wants to exist on the account before it lists anything. Ours are named, and reused. */
export function shippingRules(ways: Ways) {
  const mailed = ways.mail !== null;
  return {
    name: `STOR.IST ${mailed ? (ways.pickup ? 'mail or pickup' : 'mail') : 'pickup only'}`,
    marketplaceId: EBAY_SITE,
    categoryTypes: CATEGORIES,
    localPickup: ways.pickup,
    ...(mailed && {
      handlingTime: { unit: 'DAY', value: 3 },
      shippingOptions: [
        {
          optionType: 'DOMESTIC',
          costType: 'FLAT_RATE',
          // Any carrier: they mail it themselves. The price here is replaced on each listing.
          shippingServices: [
            { sortOrder: 1, shippingServiceCode: 'CA_StandardDelivery', shippingCost: money(1500) },
          ],
        },
      ],
    }),
  };
}
export const PAYMENT_RULES = {
  name: 'STOR.IST payment',
  marketplaceId: EBAY_SITE,
  categoryTypes: CATEGORIES,
  immediatePay: true,
};
export const RETURN_RULES = {
  name: 'STOR.IST no returns',
  marketplaceId: EBAY_SITE,
  categoryTypes: CATEGORIES,
  returnsAccepted: false,
};

/** "v1l 4j5" → "V1L 4J5", or null when it is no Canadian postal code. */
export function postalCode(typed: string): string | null {
  const s = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3)}` : null;
}
export const placeKey = (code: string) => `storist-${code.replace(' ', '').toLowerCase()}`;
export const placeBody = (code: string) => ({
  location: { address: { postalCode: code, country: 'CA' } },
  locationTypes: ['WAREHOUSE'],
  merchantLocationStatus: 'ENABLED',
  name: `Things from ${code}`,
});

/** eBay's number for a condition, and its name for the same in the Inventory API. */
const CONDITIONS: Record<string, string> = {
  '2750': 'LIKE_NEW',
  '2990': 'PRE_OWNED_EXCELLENT',
  '3000': 'USED_EXCELLENT',
  '3010': 'PRE_OWNED_FAIR',
  '4000': 'USED_VERY_GOOD',
  '5000': 'USED_GOOD',
  '6000': 'USED_ACCEPTABLE',
};
/** The nearest first. 3000 is plain "Used" in most categories. */
const NEAREST: Record<string, string[]> = {
  like_new: ['2750', '2990', '3000', '4000', '5000'],
  very_good: ['4000', '3000', '5000', '2990'],
  good: ['5000', '3000', '4000', '6000'],
  worn: ['6000', '3010', '5000', '3000'],
};
/** Each category takes only some conditions. Null: it takes no used things. */
export function conditionFor(ours: string | null, allowed: string[]): string | null {
  if (allowed.length === 0) return CONDITIONS['3000']!;
  const order = [...(NEAREST[ours ?? ''] ?? ['3000', '5000', '4000']), ...Object.keys(CONDITIONS)];
  const id = order.find((c) => allowed.includes(c));
  return id ? CONDITIONS[id]! : null;
}

/** A question eBay wants answered in a category, with our guess. */
export type Question = { name: string; answer: string; options: string[]; free: boolean };
type EbayAspect = {
  localizedAspectName?: string;
  aspectConstraint?: { aspectRequired?: boolean; aspectMode?: string };
  aspectValues?: { localizedValue?: string }[];
};
type Known = { brand: string | null; model: string | null; color: string | null };

export function questionsFrom(aspects: EbayAspect[], item: Known): Question[] {
  const guesses: Record<string, string | null> = {
    brand: item.brand,
    model: item.model,
    colour: item.color,
    color: item.color,
  };
  return aspects.flatMap((a) => {
    const name = a.localizedAspectName;
    if (!name || !a.aspectConstraint?.aspectRequired) return [];
    const all = (a.aspectValues ?? []).flatMap((v) => v.localizedValue ?? []);
    const free = a.aspectConstraint.aspectMode !== 'SELECTION_ONLY';
    const guess = guesses[name.toLowerCase()]?.trim() ?? '';
    const same = all.find((v) => v.toLowerCase() === guess.toLowerCase());
    const none = name.toLowerCase() === 'brand' ? all.find((v) => /^unbranded$/i.test(v)) : null;
    const answer = same ?? (guess && free ? guess : (none ?? ''));
    // A long list is only of use to choose from. Our answer is always in it.
    const options = free ? all.slice(0, 40) : all.slice(0, 500);
    return [{ name, answer, options, free }];
  });
}

const escaped = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');

export type OwnListing = {
  itemId: string;
  title: string;
  description: string;
  price: number;
  ways: Ways;
  categoryId: string;
  answers: Record<string, string>;
  condition: string;
  conditionNote: string | null;
  photoUrls: string[];
};

/** createOrReplaceInventoryItem. Its name there (the SKU, in the path) is the id of the thing. */
export function ownItemBody(l: OwnListing) {
  const aspects = Object.entries(l.answers).filter(([, v]) => v.trim());
  return {
    availability: { shipToLocationAvailability: { quantity: 1 } },
    condition: l.condition,
    ...(l.conditionNote?.trim() && {
      conditionDescription: l.conditionNote.trim().slice(0, 1000),
    }),
    product: {
      title: l.title,
      description: escaped(l.description).slice(0, 4000),
      imageUrls: l.photoUrls,
      aspects: Object.fromEntries(aspects.map(([k, v]) => [k, [v.trim()]])),
    },
  };
}

/** createOffer and updateOffer. */
export function ownOfferBody(
  l: OwnListing,
  rules: { shipping: string; payment: string; returns: string },
  merchantLocationKey: string,
) {
  return {
    sku: l.itemId,
    marketplaceId: EBAY_SITE,
    format: 'FIXED_PRICE',
    availableQuantity: 1,
    categoryId: l.categoryId,
    listingDescription: escaped(l.description),
    // The only length eBay has for a fixed price: until it sells or is taken off.
    listingDuration: 'GTC',
    listingPolicies: {
      fulfillmentPolicyId: rules.shipping,
      paymentPolicyId: rules.payment,
      returnPolicyId: rules.returns,
      ...(l.ways.mail !== null && {
        shippingCostOverrides: [
          { priority: 1, shippingServiceType: 'DOMESTIC', shippingCost: money(l.ways.mail) },
        ],
      }),
    },
    merchantLocationKey,
    pricingSummary: { price: money(l.price) },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Amount = { value?: string | number };
export type OwnOrder = {
  orderId?: string;
  orderPaymentStatus?: string;
  cancelStatus?: { cancelState?: string };
  lineItems?: { sku?: string; lineItemCost?: Amount; discountedLineItemCost?: Amount }[];
};

/**
 * Paid orders for things we listed. The price is without mailing and tax. Nothing about the buyer is
 * read: that stays between them on eBay.
 */
export function salesFrom(orders: OwnOrder[]) {
  return orders.flatMap((o) => {
    if (!o.orderId || o.orderPaymentStatus !== 'PAID') return [];
    if ((o.cancelStatus?.cancelState ?? 'NONE_REQUESTED') !== 'NONE_REQUESTED') return [];
    return (o.lineItems ?? []).flatMap((l) => {
      if (!l.sku || !UUID.test(l.sku)) return [];
      const price = Number((l.discountedLineItemCost ?? l.lineItemCost)?.value);
      return [
        {
          orderId: o.orderId!,
          itemId: l.sku.toLowerCase(),
          price: Number.isFinite(price) ? Math.round(price * 100) : null,
        },
      ];
    });
  });
}
