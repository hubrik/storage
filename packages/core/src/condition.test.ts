import { describe, expect, it } from 'vitest';
import { conditionInfo, ITEM_CONDITIONS, itemConditionSchema, sizeText } from './condition';

describe('conditions', () => {
  it('explains every grade once', () => {
    expect(ITEM_CONDITIONS.map((c) => c.key)).toEqual(itemConditionSchema.options);
    expect(conditionInfo('worn').label).toBe('Worn');
  });
});

describe('sizeText', () => {
  it('gives each side that was measured, in centimetres and inches', () => {
    expect(sizeText({ width_cm: 120, depth_cm: 60, height_cm: 75 })).toBe(
      '120 cm wide, 60 cm deep, 75 cm high (47 × 24 × 30 in)',
    );
    expect(sizeText({ width_cm: 60, depth_cm: 20.5, height_cm: null })).toBe(
      '60 cm wide, 20.5 cm deep (24 × 8 in)',
    );
    expect(sizeText({ width_cm: null, depth_cm: null, height_cm: 1 })).toBe('1 cm high (1 in)');
  });
  it('says nothing when nothing was measured', () => {
    expect(sizeText({ width_cm: null, depth_cm: null, height_cm: null })).toBeNull();
  });
});
