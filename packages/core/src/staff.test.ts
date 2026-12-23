import { describe, expect, it } from 'vitest';
import { addDays, formatMinutes, payPeriodLabel, shiftMinutes, payRateLabel } from './staff';

describe('staff hours and pay', () => {
  it('writes minutes as hours', () => {
    expect([0, 45, 60, 450].map(formatMinutes)).toEqual(['0 min', '45 min', '1 h', '7 h 30 min']);
  });

  it('names a pay period', () => {
    expect(payPeriodLabel('2026-12-16', '2026-12-31')).toBe('Dec 16 to 31, 2026');
  });

  it('adds days across a month and a year', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('takes the break off, and counts an open shift up to now', () => {
    const shift = { started_at: '2026-12-23T16:00:00Z', ended_at: null, break_minutes: 0 };
    expect(shiftMinutes(shift, new Date('2026-12-23T17:30:59Z'))).toBe(90);
    expect(shiftMinutes({ ...shift, ended_at: '2026-12-23T20:00:00Z', break_minutes: 30 })).toBe(
      210,
    );
    expect(shiftMinutes(shift, new Date('2026-12-23T15:59:00Z'))).toBe(0);
  });
});

describe('payRateLabel', () => {
  it('names only the parts that pay something', () => {
    const none = { hourly_cents: 0, per_pickup_cents: 0, per_period_cents: 0 };
    expect(payRateLabel({ ...none, hourly_cents: 2250, per_pickup_cents: 500 })).toBe(
      '$22.50 an hour and $5 a pickup',
    );
    expect(payRateLabel(none)).toBe('no pay');
  });
});
