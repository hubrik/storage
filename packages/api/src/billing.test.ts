import { describe, expect, it } from 'vitest';
import { adjustmentSchema, previousMonth } from './billing';

describe('previousMonth', () => {
  it('steps back a month, across a year', () => {
    expect(previousMonth('2026-12-20')).toBe('2026-11-01');
    expect(previousMonth('2027-01-01')).toBe('2026-12-01');
  });
});

describe('adjustmentSchema', () => {
  it('needs an amount and a reason', () => {
    const base = {
      adjustmentId: '50000000-0000-4000-a000-000000000001',
      customerId: '00000000-0000-4000-a000-000000000011',
    };
    expect(adjustmentSchema.safeParse({ ...base, amount: 0, reason: 'Goodwill' }).success).toBe(
      false,
    );
    expect(adjustmentSchema.safeParse({ ...base, amount: -500, reason: '' }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...base, amount: -500, reason: 'Goodwill' }).success).toBe(
      true,
    );
  });
});
