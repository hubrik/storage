import { describe, expect, it } from 'vitest';
import { listingTask } from './listings';

const base = {
  channel: 'ebay' as const,
  goal: 'listed' as const,
  status: 'active' as const,
  url: null,
  last_error: null,
  attempts: 0,
};

describe('listingTask', () => {
  it('says what staff must do', () => {
    expect(listingTask(base)).toBe('live');
    expect(listingTask({ ...base, status: 'pending' })).toBe('syncing');
    expect(listingTask({ ...base, status: 'pending', last_error: 'eBay: x', attempts: 1 })).toBe(
      'fix',
    );
    expect(listingTask({ ...base, status: 'pending', last_error: 'eBay: x', attempts: 0 })).toBe(
      'syncing',
    );
    expect(listingTask({ ...base, status: 'failed' })).toBe('fix');
    expect(listingTask({ ...base, channel: 'facebook', status: 'pending' })).toBe('post');
    expect(
      listingTask({
        ...base,
        channel: 'facebook',
        status: 'pending',
        url: 'https://www.facebook.com/x',
      }),
    ).toBe('update_post');
    expect(
      listingTask({
        ...base,
        channel: 'facebook',
        status: 'pending',
        goal: 'ended',
        url: 'https://www.facebook.com/x',
      }),
    ).toBe('take_down');
  });
});
