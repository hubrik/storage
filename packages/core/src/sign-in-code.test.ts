import { describe, expect, it } from 'vitest';
import { nextCode } from './sign-in-code';

describe('nextCode', () => {
  it('takes digits as they are typed and deleted', () => {
    expect(nextCode('', '1')).toBe('1');
    expect(nextCode('12', '123')).toBe('123');
    expect(nextCode('123', '12')).toBe('12');
    expect(nextCode('1', '')).toBe('');
  });

  it('ignores anything that is not a digit, and a seventh digit', () => {
    expect(nextCode('12', '12a')).toBe('12');
    expect(nextCode('123456', '1234567')).toBe('123456');
  });

  it('takes a pasted code, with spaces or words around it', () => {
    expect(nextCode('', '123456')).toBe('123456');
    expect(nextCode('', ' 123 456\n')).toBe('123456');
    expect(nextCode('', 'Your code is 123456. It works for 60 minutes.')).toBe('123456');
  });

  it('replaces what was there when a whole code is pasted after it', () => {
    expect(nextCode('12', '12123456')).toBe('123456');
    expect(nextCode('000000', '000000123456')).toBe('123456');
  });
});
