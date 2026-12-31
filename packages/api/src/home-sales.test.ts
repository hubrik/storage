import { describe, expect, it } from 'vitest';
import {
  addressLines,
  homeSaleOf,
  homeSaleState,
  homeSaleToSend,
  homeSaleWords,
  homeSellerGets,
  shippingText,
  type HomeSale,
} from './home-sales';

const sale: HomeSale = {
  order_id: 'a',
  title: 'Skis',
  price_cents: 4500,
  shipping_cents: 1200,
  fee_cents: 450,
  buyer_name: 'Pat',
  ship_to: null,
  sold_at: '2027-01-01T20:00:00Z',
  ship_by: '2027-01-06T20:00:00Z',
  shipped_at: null,
  carrier: null,
  tracking: null,
  settles_at: null,
  problem: null,
  cancelled_at: null,
  cancel_reason: null,
  refunded_at: null,
  done_at: null,
};
const day = '2027-01-03T20:00:00Z';

describe('selling from home in our shop', () => {
  it('says how a sale is', () => {
    expect(homeSaleState(sale)).toBe('to_send');
    expect(homeSaleState({ ...sale, shipped_at: day })).toBe('sent');
    expect(homeSaleState({ ...sale, shipped_at: day, problem: 'Broken' })).toBe('problem');
    expect(homeSaleState({ ...sale, shipped_at: day, problem: 'Broken', done_at: day })).toBe(
      'done',
    );
    expect(homeSaleState({ ...sale, cancelled_at: day })).toBe('cancelled');
  });
  it('tells the seller by when to send it and what they get', () => {
    expect(homeSaleWords(sale).next).toBe(
      'Send it by January 6, or the buyer gets their money back. You get $52.50 once it has arrived.',
    );
  });
  it('takes the fee from the price, never from the shipping', () => {
    expect(homeSellerGets(4500, 1200, 1000)).toBe(5250);
    expect(homeSellerGets(1000, 0, 0)).toBe(1000);
    expect(shippingText(0)).toBe('free shipping');
    expect(shippingText(1200)).toBe('$12 shipping');
  });
  it('goes by the newest sale, and knows what still has to be sent', () => {
    const off = { ...sale, order_id: 'old', sold_at: '2026-12-01T00:00:00Z', cancelled_at: day };
    expect(homeSaleOf({ home_sales: [off, sale] })?.order_id).toBe('a');
    expect(homeSaleToSend({ home_sales: [off] })).toBeUndefined();
    expect(
      homeSaleToSend({ home_sales: [off, { ...sale, problem: 'Where is it?' }] }),
    ).toBeTruthy();
  });
  it('writes the address as on a parcel', () => {
    expect(
      addressLines({
        name: 'Pat',
        line1: '1 Vernon St',
        line2: '',
        city: 'Nelson',
        province: 'BC',
        postal_code: 'V1L 4E1',
      }),
    ).toEqual(['Pat', '1 Vernon St', 'Nelson BC V1L 4E1', 'Canada']);
  });
});
