import { describe, expect, it } from 'vitest';
import { CANADIAN_TIME_ZONES, dateIn, wallTimeToIso, windowLabel } from './time';

const BC = 'America/Vancouver';
const NS = 'America/Halifax';

describe('site time', () => {
  // BC stopped changing its clocks in 2026. If this fails, Node is too old to know: update it.
  it('reads a winter time in BC as UTC-7', () => {
    expect(wallTimeToIso(BC, '2026-12-22', '10:00')).toBe('2026-12-22T17:00:00.000Z');
  });
  it('reads winter times before the change as UTC-8', () => {
    expect(wallTimeToIso(BC, '2025-12-22', '10:00')).toBe('2025-12-22T18:00:00.000Z');
  });
  it('reads a summer time in BC as UTC-7', () => {
    expect(wallTimeToIso(BC, '2026-07-04', '09:30')).toBe('2026-07-04T16:30:00.000Z');
  });
  it('reads the same time in another city on its own clock', () => {
    expect(wallTimeToIso(NS, '2026-12-22', '10:00')).toBe('2026-12-22T14:00:00.000Z');
    expect(wallTimeToIso('America/St_Johns', '2026-12-22', '10:00')).toBe(
      '2026-12-22T13:30:00.000Z',
    );
  });
  it('knows each site’s date', () => {
    const at = new Date('2026-12-23T05:00:00Z');
    expect(dateIn(BC, at)).toBe('2026-12-22');
    expect(dateIn(NS, at)).toBe('2026-12-23');
  });
  it('shows a time on the site’s clock', () => {
    const w = { starts_at: '2026-12-22T17:00:00Z', ends_at: '2026-12-22T19:00:00Z' };
    expect(windowLabel(w, BC)).toMatch(/^Tue, Dec\.? 22, 10:00.a\.m\.–12:00.p\.m\.$/);
    expect(windowLabel(w, NS)).toMatch(/^Tue, Dec\.? 22, 1:00.p\.m\.–3:00.p\.m\.$/);
  });
  it('offers only time zones that exist', () => {
    for (const z of CANADIAN_TIME_ZONES) expect(() => dateIn(z.id)).not.toThrow();
  });
});
