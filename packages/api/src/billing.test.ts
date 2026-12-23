import { describe, expect, it } from 'vitest';
import { adjustmentSchema, invoke, previousMonth } from './billing';
import type { StorageClient } from './client';

describe('previousMonth', () => {
  it('steps back a month, across a year', () => {
    expect(previousMonth('2026-12-20')).toBe('2026-11-01');
    expect(previousMonth('2027-01-01')).toBe('2026-12-01');
  });
});

describe('adjustmentSchema', () => {
  it('needs an amount and a reason', () => {
    const base = {
      adjustmentId: '50000000-0000-4000-a000-000000000001',
      customerId: '00000000-0000-4000-a000-000000000011',
    };
    expect(adjustmentSchema.safeParse({ ...base, amount: 0, reason: 'Goodwill' }).success).toBe(
      false,
    );
    expect(adjustmentSchema.safeParse({ ...base, amount: -500, reason: '' }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...base, amount: -500, reason: 'Goodwill' }).success).toBe(
      true,
    );
  });
});

describe('invoke', () => {
  const failing = (context: unknown) =>
    ({
      functions: {
        invoke: () =>
          Promise.resolve({
            data: null,
            error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
              context,
            }),
          }),
      },
    }) as unknown as StorageClient;
  const said = 'Could not open the bank account page. Try again in a minute.';

  it("passes on the function's own words, whichever class the answer is", async () => {
    const web = new Response(JSON.stringify({ error: said }), { status: 502 });
    await expect(invoke(failing(web), 'x', {})).rejects.toMatchObject({
      message: said,
      code: '502',
    });
    // Expo's fetch on a phone does not answer with the global Response.
    const phone = { status: 502, json: () => Promise.resolve({ error: said }) };
    await expect(invoke(failing(phone), 'x', {})).rejects.toMatchObject({ message: said });
  });
  it('never shows the technical message', async () => {
    const crashed = new Response('<html>', { status: 546 });
    await expect(invoke(failing(crashed), 'x', {})).rejects.toThrow(
      'Something went wrong on our side',
    );
    await expect(invoke(failing(new TypeError('offline')), 'x', {})).rejects.toThrow(
      'We could not reach the server',
    );
  });
});
