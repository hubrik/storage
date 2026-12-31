import { describe, expect, it } from 'vitest';
import {
  conditionFor,
  ownItemBody,
  ownOfferBody,
  postalCode,
  questionsFrom,
  salesFrom,
  shippingRules,
  type OwnListing,
} from '../../../supabase/functions/_shared/own-ebay-mapping';
import { ebayTerms } from './own-ebay';

const listing: OwnListing = {
  itemId: '7b1e1c62-4d6f-4b7e-9a51-0c0f1a2b3c4d',
  title: 'Desk lamp',
  description: 'Bright & warm.\nSmall mark.',
  price: 4500,
  ways: { mail: null, pickup: true },
  categoryId: '1',
  answers: { Brand: ' IKEA ', Type: ' ' },
  condition: 'USED_EXCELLENT',
  conditionNote: null,
  photoUrls: ['https://i.ebayimg.com/1.jpg'],
};

describe('a thing on its owner’s own eBay', () => {
  it('is mailed, picked up or both', () => {
    expect(shippingRules({ mail: null, pickup: true })).not.toHaveProperty('shippingOptions');
    expect(shippingRules({ mail: 0, pickup: false })).toMatchObject({
      name: 'STOR.IST mail',
      localPickup: false,
      handlingTime: { unit: 'DAY', value: 3 },
    });
    expect(shippingRules({ mail: 0, pickup: true }).name).toBe('STOR.IST mail or pickup');
    const rules = { shipping: 's', payment: 'p', returns: 'r' };
    expect(ownOfferBody(listing, rules, 'k').listingPolicies).not.toHaveProperty(
      'shippingCostOverrides',
    );
    const free = ownOfferBody({ ...listing, ways: { mail: 0, pickup: false } }, rules, 'k');
    expect(free.listingPolicies).toMatchObject({
      shippingCostOverrides: [{ priority: 1, shippingCost: { value: '0.00', currency: 'CAD' } }],
    });
  });

  it('leaves out what was not answered, and shows the words as typed', () => {
    expect(ownItemBody(listing).product).toMatchObject({
      description: 'Bright &amp; warm.<br>Small mark.',
      aspects: { Brand: ['IKEA'] },
    });
    expect(ownItemBody(listing)).not.toHaveProperty('conditionDescription');
  });

  it('gets the nearest condition that the category takes', () => {
    expect(conditionFor('very_good', ['1000', '3000'])).toBe('USED_EXCELLENT');
    expect(conditionFor('worn', ['3000', '4000', '5000', '6000'])).toBe('USED_ACCEPTABLE');
    expect(conditionFor(null, ['2750', '5000'])).toBe('USED_GOOD');
    expect(conditionFor('good', [])).toBe('USED_EXCELLENT');
    expect(conditionFor('good', ['1000', '1500'])).toBeNull();
  });

  it('asks only what eBay needs, with our guess', () => {
    const ask = (name: string, mode: string, values: string[], required = true) => ({
      localizedAspectName: name,
      aspectConstraint: { aspectRequired: required, aspectMode: mode },
      aspectValues: values.map((localizedValue) => ({ localizedValue })),
    });
    const known = { brand: null, model: 'Tertial', color: 'black' };
    expect(
      questionsFrom(
        [
          ask('Brand', 'FREE_TEXT', ['IKEA', 'Unbranded']),
          ask('Model', 'FREE_TEXT', []),
          ask('Colour', 'SELECTION_ONLY', ['Black', 'White']),
          ask('Type', 'SELECTION_ONLY', ['Desk Lamp']),
          ask('Height', 'FREE_TEXT', [], false),
        ],
        known,
      ).map((q) => [q.name, q.answer]),
    ).toEqual([
      ['Brand', 'Unbranded'],
      ['Model', 'Tertial'],
      ['Colour', 'Black'],
      ['Type', ''],
    ]);
    // Not one of eBay's own answers.
    expect(
      questionsFrom([ask('Colour', 'SELECTION_ONLY', ['White'])], known).map((q) => q.answer),
    ).toEqual(['']);
  });

  it('counts paid orders, without mailing', () => {
    const order = (more: object) => ({
      orderId: '1',
      orderPaymentStatus: 'PAID',
      lineItems: [{ sku: listing.itemId, lineItemCost: { value: '45.00' } }],
      ...more,
    });
    expect(
      salesFrom([
        order({}),
        order({ orderPaymentStatus: 'PENDING' }),
        order({ cancelStatus: { cancelState: 'CANCELED' } }),
        order({ lineItems: [{ sku: 'my own listing', lineItemCost: { value: '1' } }] }),
        order({
          orderId: '2',
          lineItems: [
            {
              sku: listing.itemId,
              lineItemCost: { value: '45.00' },
              discountedLineItemCost: { value: '40.10' },
            },
          ],
        }),
      ]),
    ).toEqual([
      { orderId: '1', itemId: listing.itemId, price: 4500 },
      { orderId: '2', itemId: listing.itemId, price: 4010 },
    ]);
  });

  it('reads postal codes', () => {
    expect(postalCode(' v1l4j5 ')).toBe('V1L 4J5');
    expect(postalCode('90210')).toBeNull();
  });

  it('says the terms in a line', () => {
    const l = { price_cents: 4500, mail_cents: 1500, pickup: true };
    expect(ebayTerms(l)).toBe('$45, plus $15 for mailing, or pickup');
    expect(ebayTerms({ ...l, mail_cents: null })).toBe('$45, pickup only');
    expect(ebayTerms({ ...l, mail_cents: 0, pickup: false })).toBe('$45, free mailing');
  });
});
