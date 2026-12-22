import { describe, expect, it } from 'vitest';
import { numberedNames } from './locations';

describe('numberedNames', () => {
  it('counts up from the trailing number', () => {
    expect(numberedNames('B-41', 3)).toEqual(['B-41', 'B-42', 'B-43']);
    expect(numberedNames('B-09', 2)).toEqual(['B-09', 'B-10']);
    expect(numberedNames('O-1', 1)).toEqual(['O-1']);
  });
  it('needs a trailing number', () => {
    expect(numberedNames('Front', 2)).toBeNull();
  });
});
