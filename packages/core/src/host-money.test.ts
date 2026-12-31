import { describe, expect, it } from 'vitest';
import {
  hostBillWords,
  hostEarningStatus,
  hostPaymentStatus,
  hostPeriod,
  hostShareLine,
  nextRentLine,
} from './host-money';

const paid = {
  status: 'paid' as const,
  amount_cents: 4800,
  refunded_cents: 0,
  next_try_at: null,
  dispute: null,
};

describe('paying for storage with a host', () => {
  it('says what a line is for', () => {
    expect(hostBillWords({ what: 'bin_rent', count: 2, each_cents: 1800, cents: 3600 })).toBe(
      '2 bins at $18 a month',
    );
    expect(hostBillWords({ what: 'large_intake', count: 1, each_cents: 1200, cents: 1200 })).toBe(
      'Taking in 1 large thing',
    );
  });

  it('names a month up to its last day', () => {
    expect(hostPeriod('2027-01-05', '2027-02-05')).toBe('January 5 to February 4, 2027');
    expect(hostPeriod('2027-01-05', '2027-01-06')).toBe('January 5, 2027');
  });

  it('says what comes next, and nothing after the last day', () => {
    const rent = { month_cents: 4800, paid_to: '2027-01-31' };
    expect(nextRentLine(rent, null)).toBe('Next payment: $48 on January 31.');
    expect(nextRentLine(rent, '2027-02-28')).toBe('Next payment: $48 on January 31.');
    expect(nextRentLine(rent, '2027-02-10')).toBe(
      'Next payment: January 31, for the days until February 10.',
    );
    expect(nextRentLine(rent, '2027-01-31')).toBeNull();
    expect(nextRentLine({ ...rent, month_cents: 0 }, null)).toBeNull();
  });

  it('tells the one who pays how it stands', () => {
    expect(hostPaymentStatus(paid)).toBe('Paid');
    expect(hostPaymentStatus({ ...paid, refunded_cents: 1000 })).toBe(
      'Paid. $10 paid back to you.',
    );
    expect(hostPaymentStatus({ ...paid, refunded_cents: 4800 })).toBe('Paid back to you');
    expect(
      hostPaymentStatus({ ...paid, status: 'failed', next_try_at: '2027-01-08T17:00:00Z' }),
    ).toContain('We try again on January 8');
  });

  it('tells the host only whether they get it', () => {
    const p = { status: 'failed' as const, host_cents: 3840, host_back_cents: 0 };
    expect(hostEarningStatus(p)).toContain('Not paid yet');
    expect(hostEarningStatus({ ...p, status: 'paid' })).toBe('Paid to you');
    expect(hostEarningStatus({ ...p, status: 'paid', host_back_cents: 3840 })).toBe('Went back');
    expect(hostShareLine(2000)).toContain('STOR.IST keeps 20% of the rent.');
  });
});
