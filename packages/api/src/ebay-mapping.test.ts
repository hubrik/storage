import { ITEM_CONDITIONS } from '@storage/core';
import { describe, expect, it } from 'vitest';
import {
  centsFromEbay,
  CONDITION_LABELS,
  ebayDescription,
  ebayTitle,
  inventoryItemBody,
  offerBody,
  ordersFromEbay,
} from '../../../supabase/functions/_shared/channels/ebay-mapping';

const item = {
  itemId: '7b1e1c62-4d6f-4b7e-9a51-0c0f1a2b3c4d',
  title: 'Kids bike',
  description: '16 inch wheels.',
  condition: 'very_good' as const,
  conditionNote: ' New tires. ',
  price: 6050,
  photoUrls: ['https://x.test/a.jpg'],
  city: 'Nelson',
  locationKey: 'nelson-unit',
};
const config = {
  categoryId: null,
  fulfillmentPolicyId: 'f',
  paymentPolicyId: 'p',
  returnPolicyId: 'r',
};

describe('eBay mapping', () => {
  it('keeps titles within 80 characters', () => {
    expect(ebayTitle('  A   bike ')).toBe('A bike');
    const long = ebayTitle('x'.repeat(100));
    expect(long).toHaveLength(80);
    expect(long.endsWith('…')).toBe(true);
  });

  it('turns money both ways without float drift', () => {
    expect(offerBody(item, config, '1').pricingSummary.price).toEqual({
      value: '60.50',
      currency: 'CAD',
    });
    expect(centsFromEbay({ value: '120.10' })).toBe(12010);
    expect(centsFromEbay(undefined)).toBe(0);
  });

  it('builds a used, single-quantity, fixed-price GTC offer on eBay Canada', () => {
    expect(inventoryItemBody(item)).toMatchObject({
      condition: 'USED_GOOD',
      conditionDescription: 'Very good. New tires.',
      availability: { shipToLocationAvailability: { quantity: 1 } },
      product: { title: 'Kids bike', imageUrls: ['https://x.test/a.jpg'] },
    });
    expect(offerBody(item, config, '123')).toMatchObject({
      sku: item.itemId,
      marketplaceId: 'EBAY_CA',
      format: 'FIXED_PRICE',
      listingDuration: 'GTC',
      categoryId: '123',
      listingPolicies: { fulfillmentPolicyId: 'f', paymentPolicyId: 'p', returnPolicyId: 'r' },
    });
  });

  it('uses the same words for the condition as the shop', () => {
    expect(CONDITION_LABELS).toEqual(
      Object.fromEntries(ITEM_CONDITIONS.map((c) => [c.key, c.label])),
    );
  });

  it('says where to pick it up, from the site it is at', () => {
    expect(ebayDescription(item)).toBe(
      '16 inch wheels.\n\nCondition: Very good. New tires.\n\nPick up in Nelson.',
    );
    expect(ebayDescription({ ...item, city: null, condition: null })).toBe('16 inch wheels.');
    const halifax = { ...item, city: 'Halifax', locationKey: 'halifax-unit' };
    expect(offerBody(halifax, config, '1')).toMatchObject({
      merchantLocationKey: 'halifax-unit',
      listingDescription:
        '16 inch wheels.\n\nCondition: Very good. New tires.\n\nPick up in Halifax.',
    });
  });

  it('keeps only paid, not-cancelled orders for our things', () => {
    const order = (over: object) => ({
      orderId: 'o1',
      orderPaymentStatus: 'PAID',
      cancelStatus: { cancelState: 'NONE_REQUESTED' },
      totalMarketplaceFee: { value: '7.80' },
      buyer: { username: 'u1' },
      lineItems: [{ sku: item.itemId.toUpperCase(), total: { value: '60.00' } }],
      ...over,
    });
    expect(
      ordersFromEbay([
        order({}),
        order({ orderId: 'o2', orderPaymentStatus: 'PENDING' }),
        order({ orderId: 'o3', cancelStatus: { cancelState: 'CANCELED' } }),
        order({ orderId: 'o4', lineItems: [{ sku: 'not-ours', total: { value: '1' } }] }),
      ]),
    ).toEqual([
      {
        orderId: 'o1',
        itemId: item.itemId,
        price: 6000,
        fees: 780,
        buyerName: 'u1',
        buyerEmail: null,
      },
    ]);
  });
});
