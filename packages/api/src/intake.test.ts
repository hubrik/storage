import { describe, expect, it } from 'vitest';
import { classify } from './intake';

describe('classify', () => {
  it('retries when there was no answer', () => {
    expect(classify(0, 'Network request failed')).toMatchObject({ retry: true });
  });
  it('parks refusals from the database, even when PostgREST says 500', () => {
    expect(classify(500, 'Unknown label', 'P0002')).toMatchObject({ retry: false });
    expect(classify(400, 'Oversized', '22023')).toMatchObject({ retry: false });
    expect(classify(403, 'Only staff', '42501')).toMatchObject({ retry: false });
  });
  it('retries connection trouble and expired sign-ins', () => {
    expect(classify(503, 'down', '08006')).toMatchObject({ retry: true });
    expect(classify(401, 'JWT expired', 'PGRST301')).toMatchObject({ retry: true });
    expect(classify(502, 'Bad gateway')).toMatchObject({ retry: true });
  });
});
