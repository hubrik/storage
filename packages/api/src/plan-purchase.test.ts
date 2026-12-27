import { describe, expect, it, vi } from 'vitest';
import { ActionError } from './pickups';
import { restorePlan, settlePurchase } from './plan-purchase';

const fails = (error: Error) => () => Promise.reject(error);
const is = (live: boolean) => () => Promise.resolve(live);

describe('a purchase from the App Store', () => {
  it('is dealt with once our server has it', async () => {
    const finish = vi.fn(() => Promise.resolve());
    expect(await settlePurchase(is(true), finish)).toMatchObject({ ok: true });
    expect(finish).toHaveBeenCalledOnce();
  });

  it('says nothing about an old one that has ended', async () => {
    const finish = vi.fn(() => Promise.resolve());
    expect(await settlePurchase(is(false), finish)).toBeNull();
    expect(finish).toHaveBeenCalledOnce();
  });

  it('comes back later when our server cannot be reached', async () => {
    const finish = vi.fn(() => Promise.resolve());
    const result = await settlePurchase(fails(new ActionError('No connection')), finish);
    expect(result).toMatchObject({ ok: false, text: expect.stringContaining('starts by itself') });
    expect(finish).not.toHaveBeenCalled();
  });

  it('does not come back when it is of another account', async () => {
    const finish = vi.fn(() => Promise.resolve());
    const error = new ActionError('Bought with another account', '409');
    expect(await settlePurchase(fails(error), finish)).toEqual({ ok: false, text: error.message });
    expect(finish).toHaveBeenCalledOnce();
  });
});

describe('restoring the plan', () => {
  it('takes the first one that still runs', async () => {
    const error = new ActionError('Not known');
    expect(await restorePlan([is(false), fails(error), is(true)])).toMatchObject({ ok: true });
  });

  it('says why there is none', async () => {
    expect(await restorePlan([])).toMatchObject({
      ok: false,
      text: expect.stringMatching(/no plan/),
    });
    expect(await restorePlan([fails(new ActionError('Another account'))])).toEqual({
      ok: false,
      text: 'Another account',
    });
  });
});
