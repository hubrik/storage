import { describe, expect, it } from 'vitest';
import {
  intakeReducer,
  newIntakeSession,
  sizesFor,
  type IntakeAction,
  type IntakeSession,
} from './intake-session';

const run = (actions: IntakeAction[], start: IntakeSession = newIntakeSession()) =>
  actions.reduce(intakeReducer, start);

describe('intake session', () => {
  it('bin, items, shelf, and round again', () => {
    const s = run([
      { type: 'container_scanned', code: 'B14', kind: 'bin', checked: true },
      { type: 'item_added' },
      { type: 'item_added' },
      { type: 'container_done' },
    ]);
    expect(s.step).toBe('shelf');
    const after = intakeReducer(s, { type: 'shelf_scanned' });
    expect(after).toMatchObject({
      step: 'container',
      totalItems: 2,
      containers: 1,
      itemsInContainer: 0,
    });
    expect(after.container).toBeUndefined();
  });

  it('a spot needs no shelf', () => {
    const s = run([
      { type: 'container_scanned', code: 'O2', kind: 'spot', checked: true },
      { type: 'item_added' },
      { type: 'container_done' },
    ]);
    expect(s).toMatchObject({ step: 'container', containers: 1, totalItems: 1 });
  });

  it('an empty bin goes back to scanning without a shelf', () => {
    const s = run([
      { type: 'container_scanned', code: 'B1', kind: 'bin', checked: false },
      { type: 'container_done' },
    ]);
    expect(s).toMatchObject({ step: 'container', containers: 0 });
  });

  it('ignores actions out of turn', () => {
    const s = newIntakeSession();
    expect(intakeReducer(s, { type: 'item_added' })).toBe(s);
    expect(intakeReducer(s, { type: 'shelf_scanned' })).toBe(s);
  });

  it('can step back from the shelf to add one more item', () => {
    const s = run([
      { type: 'container_scanned', code: 'B14', kind: 'bin', checked: true },
      { type: 'item_added' },
      { type: 'container_done' },
      { type: 'cancel_container' },
      { type: 'item_added' },
    ]);
    expect(s).toMatchObject({ step: 'items', itemsInContainer: 2 });
  });

  it('offers sizes that fit the container', () => {
    expect(sizesFor('bin')).not.toContain('oversized');
    expect(sizesFor('spot')).toContain('oversized');
    expect(sizesFor('shelf')).toContain('oversized');
  });
});
