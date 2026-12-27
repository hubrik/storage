import { describe, expect, it } from 'vitest';
import { parseSize, sizeFields, placeSizeText } from './place-size';

const typed = (width: string, depth: string, height: string) => ({ width, depth, height });
const none = { width: null, depth: null, height: null };

describe('placeSizeText', () => {
  it('gives a bin in inches and a room in feet', () => {
    expect(placeSizeText('bin', { width: 24, depth: 18, height: 12 })).toBe('24 × 18 × 12 in');
    expect(placeSizeText('locker', { width: 126, depth: 96, height: 48 })).toBe('10.5 × 8 × 4 ft');
  });
  it('leaves out what is not known', () => {
    expect(placeSizeText('shelf', { width: 48, depth: 18, height: null })).toBe('48 × 18 in');
    expect(placeSizeText('shelf', { ...none, height: 72 })).toBe('72 in high');
    expect(placeSizeText('bin', none)).toBeNull();
  });
});

describe('parseSize', () => {
  it('reads inches for a bin, and feet for a room', () => {
    expect(parseSize('bin', typed('24', ' 18.4 ', '12'))).toEqual({
      ok: true,
      size: { width: 24, depth: 18, height: 12 },
    });
    expect(parseSize('locker', typed('10,5', '8', ''))).toEqual({
      ok: true,
      size: { width: 126, depth: 96, height: null },
    });
  });
  it('gives back what it was given', () => {
    const size = { width: 125, depth: 97, height: 49 };
    for (const kind of ['locker', 'bin'] as const)
      expect(parseSize(kind, sizeFields(kind, size))).toEqual({ ok: true, size });
  });
  it('clears a size when nothing is typed', () => {
    expect(parseSize('bin', typed('', ' ', ''))).toEqual({ ok: true, size: none });
  });
  it.each([
    [typed('24', '', '12'), 'Type both the width and the depth.'],
    [typed('two', '18', ''), 'Type the width as a number, such as 24.'],
    [typed('24', '-3', ''), 'Type the depth as a number, such as 24.'],
    [typed('24', '18', '0'), 'The height is too small.'],
    [typed('99999', '18', '1'), 'The width is too big.'],
  ])('refuses %j', (fields, message) => {
    expect(parseSize('bin', fields)).toEqual({ ok: false, message });
  });
});
