import { describe, expect, it } from 'vitest';
import type { Statement } from './billing';
import type { BillPreview } from './customer';
import {
  cardLine,
  describeBill,
  describePlanPayment,
  describeStatement,
  paymentDay,
  statementMonth,
} from './my-money';

const bill: BillPreview = {
  month_start: '2026-12-01T08:00:00Z',
  month_end: '2027-01-01T08:00:00Z',
  bins: 2,
  oversized_spots: 1,
  shelf_things: 0,
  bin_price: 1500,
  oversized_price: 3000,
  shelf_price: 1500,
  intake_fee: 0,
  commission_rate_bps: 3000,
  storage: 6000,
  intake: 0,
  charges: 6000,
  sales: 0,
  commission: 0,
  credit: 0,
  due: 6000,
  left_over: 0,
};
const past: Statement = {
  id: '00000000-0000-4000-a000-000000000001',
  customer_id: '00000000-0000-4000-a000-000000000002',
  period: '2026-11-01',
  storage: 3000,
  intake: 0,
  tax: 150,
  adjustments: -500,
  sales: 0,
  commission: 0,
  total_charges: 2650,
  credit_applied: 1000,
  carried_in: 0,
  amount_due: 1650,
  status: 'paid',
  attempts: 1,
  next_attempt_at: null,
  last_error: null,
  paid_at: null,
  created_at: '2026-12-01T09:00:00Z',
};

describe('describeBill', () => {
  it('says what is paid for and how much sales cover', () => {
    expect(describeBill(bill)).toEqual({
      parts: '2 bins × $15 + 1 oversized × $30',
      covered: 0,
      coverLine: 'Put things up for sale and your share comes off this bill.',
    });
    expect(describeBill({ ...bill, credit: 1500 })).toMatchObject({ covered: 25 });
    expect(describeBill({ ...bill, credit: 9000, left_over: 3000 })).toMatchObject({
      covered: 100,
      coverLine: 'Your sales cover the whole bill. $30 extra is yours.',
    });
  });

  it('is covered when there is nothing to pay for', () => {
    expect(describeBill({ ...bill, charges: 0, credit: 100 }).covered).toBe(100);
    expect(describeBill({ ...bill, charges: 0 }).covered).toBe(0);
  });
});

describe('describeStatement', () => {
  it('lists what a past bill was made up of', () => {
    expect(describeStatement(past)).toEqual({
      status: 'Paid',
      line: 'Storage $30, tax $1.50, credit $5, paid by your sales $10',
    });
    expect(statementMonth(past.period)).toBe('November 2026');
  });

  it('says when a failed card is tried again', () => {
    expect(
      describeStatement({ ...past, status: 'failed', next_attempt_at: '2026-12-04T17:00:00Z' })
        .status,
    ).toBe('Card payment failed. We try again on December 4.');
  });
});

it('names the card', () => {
  expect(cardLine({ brand: 'visa', last4: '4242' })).toMatch(/^Visa ending 4242\./);
  expect(cardLine(null)).toMatch(/^No card yet\./);
});

it('says how a payment for the plan stands', () => {
  const paid = {
    id: '7d1f7c1e-3f0a-4d0e-9a53-0f1b1a2c3d4e',
    amount_cents: 1500,
    currency: 'CAD',
    refunded_cents: 0,
    dispute: null,
    paid_at: '2026-12-27T02:00:00Z',
  };
  expect(describePlanPayment(paid)).toBe('Paid');
  expect(describePlanPayment({ ...paid, dispute: 'won' })).toBe('Paid');
  expect(describePlanPayment({ ...paid, refunded_cents: 500 })).toBe('Paid. $5 paid back to you.');
  expect(describePlanPayment({ ...paid, currency: 'USD', refunded_cents: 500 })).toBe(
    'Paid. $5 USD paid back to you.',
  );
  expect(describePlanPayment({ ...paid, refunded_cents: 1500 })).toBe('Paid back to you');
  expect(describePlanPayment({ ...paid, dispute: 'open' })).toBe('Your bank is looking into it');
  expect(describePlanPayment({ ...paid, dispute: 'lost' })).toBe('Paid back to you');
  expect(paymentDay(paid.paid_at)).toBe('December 26, 2026');
});
