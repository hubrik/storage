import { describe, expect, it } from 'vitest';
import { unitTimeToIso, unitToday } from './time';

describe('unit time', () => {
  // BC stopped changing its clocks in 2026. If this fails, Node is too old to know: update it.
  it('reads a winter time in Nelson as UTC-7', () => {
    expect(unitTimeToIso('2026-12-22', '10:00')).toBe('2026-12-22T17:00:00.000Z');
  });
  it('reads winter times before the change as UTC-8', () => {
    expect(unitTimeToIso('2025-12-22', '10:00')).toBe('2025-12-22T18:00:00.000Z');
  });
  it('reads a summer time as UTC-7', () => {
    expect(unitTimeToIso('2026-07-04', '09:30')).toBe('2026-07-04T16:30:00.000Z');
  });
  it('knows the date at the unit when it is already tomorrow in UTC', () => {
    expect(unitToday(new Date('2026-12-23T05:00:00Z'))).toBe('2026-12-22');
  });
});
