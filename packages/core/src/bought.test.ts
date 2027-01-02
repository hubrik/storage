import { describe, expect, it } from 'vitest';
import { boughtText, readBought } from './bought';

const NOW = new Date(2027, 0, 2, 12);

describe('when something was bought', () => {
  it.each([
    ['2021', '2021'],
    [' June 2021 ', '2021-06'],
    ['Sept. 2021', '2021-09'],
    ['June 14, 2021', '2021-06-14'],
    ['14th june 2021', '2021-06-14'],
    ['2021-6', '2021-06'],
    ['2021-06-04', '2021-06-04'],
    ['Feb 29 2020', '2020-02-29'],
    ['2027-01-02', '2027-01-02'],
    ['January 2027', '2027-01'],
  ])('reads %s', (typed, bought) => {
    expect(readBought(typed, NOW)).toBe(bought);
    expect(readBought(boughtText(bought), NOW)).toBe(bought);
  });
  it.each([
    '',
    '21',
    '1850',
    '2028',
    'January 3, 2027',
    'February 2027',
    'Feb 30, 2021',
    'June 0, 2021',
    '2021-13',
    '2021-00',
    'Juny 2021',
    'ju 2021',
    '06/07/2021',
    'last year',
  ])('does not guess at "%s"', (typed) => expect(readBought(typed, NOW)).toBeNull());
  it('is written out', () =>
    expect(['2021', '2021-06', '2021-06-04'].map(boughtText)).toEqual([
      '2021',
      'June 2021',
      'June 4, 2021',
    ]));
});
