import { describe, expect, it } from 'vitest';
import { clockTime, clockWords, hoursLines } from './hosts';

describe('opening times', () => {
  it.each([
    ['9', '09:00'],
    ['9:30 am', '09:30'],
    ['5pm', '17:00'],
    ['12 am', '00:00'],
    ['12 p.m.', '12:00'],
    ['17:45', '17:45'],
  ])('reads %s', (typed, time) => expect(clockTime(typed)).toBe(time));

  it.each(['', 'noon', '25', '9:75', '13 pm', '0 am'])('refuses "%s"', (typed) =>
    expect(clockTime(typed)).toBeNull(),
  );

  it('says it in words', () => {
    expect(clockWords('00:00')).toBe('12 am');
    expect(clockWords('17:30')).toBe('5:30 pm');
  });

  it('starts the week on Monday', () =>
    expect(
      hoursLines([
        { weekday: 0, opens: '13:00', closes: '15:00' },
        { weekday: 6, opens: '09:00', closes: '12:00' },
      ]),
    ).toEqual(['Saturday 9 am to 12 pm', 'Sunday 1 pm to 3 pm']));
});
