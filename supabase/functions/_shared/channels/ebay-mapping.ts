// Pure mapping between our things and eBay's Sell API bodies. No imports, so the unit tests
// in packages/api can run it too. Field names are from eBay's Inventory API spec (v1.18.8);
// the Fulfillment order fields are from eBay's documentation and are checked in the sandbox.

export const EBAY_MARKETPLACE = 'EBAY_CA';
export const EBAY_CURRENCY = 'CAD';

export type EbayConfig = {
  categoryId: string | null;
  fulfillmentPolicyId: string;
  paymentPolicyId: string;
  returnPolicyId: string;
};

/** Same words as in the shop (packages/core/src/condition.ts); a unit test keeps them equal. */
export const CONDITION_LABELS = {
  like_new: 'Like new',
  very_good: 'Very good',
  good: 'Good',
  worn: 'Worn',
} as const;

export type EbayItemInput = {
  itemId: string;
  title: string;
  description: string | null;
  /** What staff found when they checked it. */
  condition: keyof typeof CONDITION_LABELS | null;
  conditionNote: string | null;
  price: number;
  photoUrls: string[];
  /** Where the buyer picks it up; left out of the text when the site has no city yet. */
  city: string | null;
  /** The site's inventory location on eBay. */
  locationKey: string;
};

/** eBay titles are at most 80 characters. */
export function ebayTitle(title: string): string {
  const t = title.replace(/\s+/g, ' ').trim();
  return t.length <= 80 ? t : `${t.slice(0, 79).trimEnd()}…`;
}

export function ebayDescription(item: EbayItemInput): string {
  const condition = ebayCondition(item);
  return [
    item.description?.trim() || item.title.trim(),
    condition && `Condition: ${condition}`,
    item.city && `Pick up in ${item.city}.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Our grade in words. eBay's own grades depend on the category, so we send the safe one for all. */
export function ebayCondition(
  item: Pick<EbayItemInput, 'condition' | 'conditionNote'>,
): string | undefined {
  if (!item.condition) return undefined;
  const note = item.conditionNote?.trim();
  return `${CONDITION_LABELS[item.condition]}.${note ? ` ${note}` : ''}`;
}

export function ebayMoney(cents: number): { value: string; currency: string } {
  return { value: (cents / 100).toFixed(2), currency: EBAY_CURRENCY };
}

/** Parse eBay's { value: "12.30" } into cents. */
export function centsFromEbay(amount: { value?: string | number } | null | undefined): number {
  const v = Number(amount?.value ?? 0);
  return Number.isFinite(v) ? Math.round(v * 100) : 0;
}

/** createOrReplaceInventoryItem body. The SKU (path) is our item id. */
export function inventoryItemBody(item: EbayItemInput) {
  return {
    availability: { shipToLocationAvailability: { quantity: 1 } },
    condition: 'USED_GOOD',
    conditionDescription: ebayCondition(item),
    product: {
      title: ebayTitle(item.title),
      description: ebayDescription(item),
      imageUrls: item.photoUrls.slice(0, 24),
      aspects: {},
    },
  };
}

/** createOffer / updateOffer body. */
export function offerBody(item: EbayItemInput, config: EbayConfig, categoryId: string) {
  return {
    sku: item.itemId,
    marketplaceId: EBAY_MARKETPLACE,
    format: 'FIXED_PRICE',
    availableQuantity: 1,
    categoryId,
    listingDescription: ebayDescription(item),
    // GTC is the only duration eBay supports for fixed-price listings.
    listingDuration: 'GTC',
    listingPolicies: {
      fulfillmentPolicyId: config.fulfillmentPolicyId,
      paymentPolicyId: config.paymentPolicyId,
      returnPolicyId: config.returnPolicyId,
    },
    merchantLocationKey: item.locationKey,
    pricingSummary: { price: ebayMoney(item.price) },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type EbayOrder = {
  orderId?: string;
  orderPaymentStatus?: string;
  cancelStatus?: { cancelState?: string };
  totalMarketplaceFee?: { value?: string };
  buyer?: { username?: string; buyerRegistrationAddress?: { fullName?: string; email?: string } };
  lineItems?: { sku?: string; total?: { value?: string } }[];
};

/** Paid, not-cancelled eBay orders for our things (SKU = item id), one entry per line. */
export function ordersFromEbay(orders: EbayOrder[]) {
  const out: {
    orderId: string;
    itemId: string;
    price: number;
    fees: number;
    buyerName: string | null;
    buyerEmail: string | null;
  }[] = [];
  for (const o of orders) {
    if (!o.orderId || o.orderPaymentStatus !== 'PAID') continue;
    if (o.cancelStatus?.cancelState && o.cancelStatus.cancelState !== 'NONE_REQUESTED') continue;
    const lines = (o.lineItems ?? []).filter((l) => l.sku && UUID.test(l.sku));
    const fees = centsFromEbay(o.totalMarketplaceFee);
    lines.forEach((l, i) =>
      out.push({
        orderId: lines.length === 1 ? o.orderId! : `${o.orderId}:${i}`,
        itemId: l.sku!.toLowerCase(),
        price: centsFromEbay(l.total),
        // Order-level fees go on the first line.
        fees: i === 0 ? fees : 0,
        buyerName: o.buyer?.buyerRegistrationAddress?.fullName ?? o.buyer?.username ?? null,
        buyerEmail: o.buyer?.buyerRegistrationAddress?.email ?? null,
      }),
    );
  }
  return out;
}
