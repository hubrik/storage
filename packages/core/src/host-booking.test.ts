import { describe, expect, it } from 'vitest';
import {
  bringLine,
  quoteLine,
  renterVisitWords,
  sealNumber,
  searchHosts,
  VISIT_STATUSES,
  visitDays,
  visitWhen,
} from './host-booking';

const TZ = 'America/Vancouver';
const prices = {
  bin_price_cents: 1800,
  large_price_cents: 3000,
  bin_intake_cents: 1000,
  thing_intake_cents: 300,
};

describe('storing with a host', () => {
  it('groups the times by the day where the space is', () => {
    const days = visitDays(
      ['2027-07-04T01:00:00Z', '2027-07-04T01:30:00Z', '2027-07-04T17:00:00Z'],
      TZ,
    );
    expect(days.map((d) => [d.day, d.times.length])).toEqual([
      ['2027-07-03', 2],
      ['2027-07-04', 1],
    ]);
    expect(days[1]?.name).toBe('Sunday, July 4');
    expect(days[1]?.short).toBe('Sun, Jul 4');
    expect(visitWhen('2027-07-04T17:00:00Z', TZ)).toMatch(/^Sunday, July 4 at 10:00\sa\.m\.$/);
  });

  it('adds up what it costs', () => {
    expect(quoteLine(prices, 2, 1)).toBe('$66 a month, and $23 once to take it in.');
    expect(quoteLine({ ...prices, bin_intake_cents: 0 }, 1, 0)).toBe('$18 a month.');
    expect(bringLine(2, 1)).toBe('2 bins and 1 large thing');
    expect(bringLine(0, 2)).toBe('2 large things');
  });

  it('finds a host by any of its words', () => {
    const hosts = [
      { host: 'Maya', area: 'Uphill, Nelson', intro: 'A dry garage' },
      { host: 'Sam', area: 'Fairview, Nelson', intro: 'A heated basement' },
    ];
    expect(searchHosts(hosts, 'nelson, garage').map((h) => h.host)).toEqual(['Maya']);
    expect(searchHosts(hosts, ' ')).toHaveLength(2);
    expect(searchHosts(hosts, 'castlegar')).toEqual([]);
  });

  it('has words for every state, and says who called it off', () => {
    for (const status of VISIT_STATUSES)
      for (const kind of ['in', 'out'] as const) {
        const w = renterVisitWords({ kind, status, starts_at: '2027-01-03T17:00:00Z' }, 'Maya', TZ);
        expect(w.title && w.words).toBeTruthy();
      }
    const off = { kind: 'in', status: 'cancelled', starts_at: '2027-01-03T17:00:00Z' } as const;
    expect(renterVisitWords({ ...off, ended_by: 'renter' }, 'Maya', TZ).title).toMatch(/^You/);
    expect(renterVisitWords({ ...off, ended_by: 'host' }, 'Maya', TZ).title).toMatch(/^Maya/);
  });

  it('reads a seal number', () => {
    expect(sealNumber(' a 100 ')).toBe('A100');
    expect(sealNumber('?')).toBeNull();
  });
});
