import { describe, expect, it } from 'vitest';
import { firstName } from './person-name';

describe('firstName', () => {
  it('takes the first word', () => {
    expect(firstName('Maya Customer')).toBe('Maya');
    expect(firstName('  Maya   Customer ')).toBe('Maya');
    expect(firstName('Cher')).toBe('Cher');
  });
  it('leaves out a comma after it', () => {
    expect(firstName('Maya, Customer')).toBe('Maya');
    expect(firstName('Maya,')).toBe('Maya');
  });
  it('gives nothing for no name', () => {
    expect(firstName(' ')).toBe('');
  });
});
