import { describe, expect, it } from 'vitest';
import {
  claimKindsFor,
  hostClaimStatus,
  leavingLine,
  ratingLine,
  spotCheckWords,
} from './host-trust';

describe('trust between a host and who stores', () => {
  it('offers a damaged space to hosts only', () => {
    expect(claimKindsFor('renter')).toEqual(['damaged', 'missing', 'other']);
    expect(claimKindsFor('host')).toContain('space');
  });
  it('says how it ended from where they stand', () => {
    const closed = { status: 'closed', outcome: 'host' } as const;
    expect(hostClaimStatus({ ...closed, you: 'host' })).toBe('Closed: we agree with you');
    expect(hostClaimStatus({ ...closed, you: 'renter' })).toBe('Closed: we do not agree with you');
    expect(hostClaimStatus({ status: 'open', outcome: null, you: 'host' })).toBe(
      'We are looking at it',
    );
  });
  it('shows no stars without reviews', () => {
    expect(ratingLine({ stars: null, count: 0 })).toBeNull();
    expect(ratingLine({ stars: 4.5, count: 2 })).toBe('4.5 out of 5 stars, from 2 people');
  });
  it('words a check and a last day', () => {
    expect(spotCheckWords({ status: 'open', missed_at: 'x' })).toBe('Missed, and not done yet');
    expect(leavingLine('2027-06-03')).toBe('Everything has to leave by June 3, 2027.');
  });
});
