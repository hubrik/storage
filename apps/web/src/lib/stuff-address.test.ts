import { ALL_STUFF } from '@storage/core';
import { describe, expect, it } from 'vitest';
import { readStuffView, stuffAddress, type StuffView } from './stuff-address';

const read = (address: string) => readStuffView(new URL(address, 'https://stor.ist').searchParams);
const usual: StuffView = { q: '', filters: ALL_STUFF, sort: 'category', view: 'photos' };

describe('the address of My stuff', () => {
  it('is short when nothing is picked', () => {
    expect(stuffAddress(usual)).toBe('/stuff');
    expect(read('/stuff')).toEqual(usual);
  });
  it('keeps everything that is typed and picked', () => {
    const view: StuffView = {
      q: 'tent & poles',
      filters: {
        group: 'for_sale',
        kinds: ['camping', ''],
        types: ['tents'],
        places: ['bin', 'own'],
        sizes: ['large'],
        needs: ['details'],
        tags: ['sell', 'garbage'],
        owners: ['team-robin', 'sam'],
      },
      sort: 'worth',
      view: 'list',
    };
    expect(read(stuffAddress(view, 'someone'))).toEqual(view);
    expect(stuffAddress(view, 'someone')).toContain('of=someone');
  });
  it('leaves out what it does not know', () => {
    expect(read('/stuff?show=x&place=moon&size=tiny&need=&tag=burn&sort=up&view=map')).toEqual(
      usual,
    );
  });
});
