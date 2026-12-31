import { describe, expect, it } from 'vitest';
import {
  binNames,
  bookDeliverySchema,
  deliveryLeft,
  deliveryPriceLine,
  thingsLine,
} from './deliveries';
import type { MyItem } from './customer';
import { deliveryOf, describeItem } from './my-stuff';

describe('deliveries in words', () => {
  it('says the price once, for everything', () => {
    expect(deliveryPriceLine(2000)).toBe(
      'The delivery is $20, however many bins you pick. It goes on your monthly bill once we have been. Cancelling is free.',
    );
    expect(deliveryPriceLine(2000, 'Maya')).toContain('on Maya’s monthly bill');
    expect(deliveryPriceLine(0)).toBe('The delivery is free.');
  });

  it('shortens a long list of things', () => {
    expect(thingsLine(['Lamp', 'Skis'])).toBe('Lamp, Skis');
    expect(thingsLine(['Lamp', 'Skis', 'Tent', 'Rope', 'Pan'])).toBe('Lamp, Skis, Tent and 2 more');
  });

  it('names one bin or more', () => {
    expect(binNames([{ name: 'B-09' }])).toBe('Bin B-09');
    expect(binNames([{ name: 'B-09' }, { name: 'B-21' }])).toBe('Bins B-09, B-21');
  });

  it('has left once one bin is in the van', () => {
    const bin = { location_id: 'x', name: 'B-09', loaded_at: null };
    expect(deliveryLeft({ bins: [bin] })).toBe(false);
    expect(deliveryLeft({ bins: [bin, { ...bin, loaded_at: '2027-01-02' }] })).toBe(true);
  });
});

describe('bookDeliverySchema', () => {
  const booking = {
    deliveryId: '30000000-0000-4000-a000-000000000001',
    binIds: ['10000000-0000-4000-a000-000000000001'],
    date: '2027-01-02',
    address: '12 Baker St',
  };
  it('needs a bin, a day and an address', () => {
    expect(bookDeliverySchema.safeParse(booking).success).toBe(true);
    expect(bookDeliverySchema.safeParse({ ...booking, binIds: [] }).error?.issues[0]?.message).toBe(
      'Pick at least one bin',
    );
    expect(bookDeliverySchema.safeParse({ ...booking, date: undefined }).success).toBe(false);
    expect(bookDeliverySchema.safeParse({ ...booking, address: ' x ' }).success).toBe(false);
  });
});

describe('a thing in a bin we are bringing', () => {
  const item = (status: MyItem['status'], delivery: string) =>
    ({
      status,
      in_own_place: false,
      location: null,
      posts: [],
      home_sales: [],
      home_listing: null,
      deliveries: [
        { delivery: { id: 'a', status: 'cancelled', delivery_date: '2026-12-01' } },
        { delivery: { id: 'b', status: delivery, delivery_date: '2027-01-02' } },
      ],
    }) as unknown as MyItem;

  it('says when it comes, not that it can be collected', () => {
    expect(describeItem(item('return_requested', 'booked')).meta).toMatch(/^Delivery Sat/);
    expect(describeItem(item('ready', 'booked'))).toMatchObject({
      label: 'Coming home',
      meta: 'In the van',
    });
  });
  it('is as before without one', () => {
    expect(deliveryOf(item('ready', 'cancelled'))).toBeUndefined();
    expect(describeItem(item('ready', 'cancelled')).meta).toBe('Ready to collect');
  });
});
