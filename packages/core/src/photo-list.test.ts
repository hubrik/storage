import { describe, expect, it } from 'vitest';
import { assignIds, cropFor, listPhotoSize, splitForBin } from './photo-list';

/** What Claude counts: squares of 28 pixels. */
const squares = (s: { width: number; height: number }) =>
  Math.ceil(s.width / 28) * Math.ceil(s.height / 28);

describe('listPhotoSize', () => {
  it.each([
    [3024, 4032],
    [4032, 3024],
    [4000, 4000],
    [8064, 6048],
    [6000, 1500],
  ])('sends %i by %i at a size that is not shrunk again', (width, height) => {
    const size = listPhotoSize(width, height);
    expect(squares(size)).toBeLessThanOrEqual(4784);
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(2576);
    expect(size.width / size.height).toBeCloseTo(width / height, 2);
  });
  it('leaves a small photo alone', () => {
    expect(listPhotoSize(1200, 1600)).toEqual({ width: 1200, height: 1600 });
  });
});

describe('cropFor', () => {
  const photo = { width: 1000, height: 800 };
  it('keeps some room, and stays inside the photo', () => {
    expect(cropFor({ left: 200, top: 200, right: 300, bottom: 250 }, photo)).toEqual({
      originX: 188,
      originY: 188,
      width: 124,
      height: 74,
    });
    expect(cropFor({ left: 0, top: 0, right: 1000, bottom: 900 }, photo)).toEqual({
      originX: 0,
      originY: 0,
      width: 1000,
      height: 800,
    });
  });
  it('gives nothing for a box that is not one', () => {
    expect(cropFor({ left: 300, top: 200, right: 200, bottom: 100 }, photo)).toBeNull();
    expect(cropFor({ left: 5000, top: 0, right: 5100, bottom: 100 }, photo)).toBeNull();
    expect(cropFor({ left: 10, top: 10, right: 14, bottom: 14 }, photo)).toBeNull();
  });
});

describe('assignIds', () => {
  let n = 0;
  const newId = () => `new-${++n}`;
  it('gives a line on the booking to the first thing that is surely going', () => {
    n = 0;
    const found = [
      { booked_id: 'bunch', sure: false },
      { booked_id: 'bunch', sure: true },
      { booked_id: 'bunch', sure: true },
      { booked_id: null, sure: true },
    ];
    expect(assignIds(found, new Set(), newId).map((t) => t.id)).toEqual([
      'new-1',
      'bunch',
      'new-2',
      'new-3',
    ]);
  });
  it('never uses a line twice across photos', () => {
    const things = assignIds([{ booked_id: 'bunch', sure: true }], new Set(['bunch']), newId);
    expect(things.map((t) => t.id)).not.toContain('bunch');
  });
});

it('keeps big, unticked and unnamed things out of the bin', () => {
  const thing = (title: string, size: 'small' | 'oversized', taking = true) => ({
    id: title,
    title,
    size,
    taking,
  });
  const { bin, own } = splitForBin([
    thing('Rope', 'small'),
    thing('Couch', 'oversized'),
    thing('Stool', 'small', false),
    thing(' ', 'small'),
  ]);
  expect(bin.map((t) => t.title)).toEqual(['Rope']);
  expect(own.map((t) => t.title)).toEqual(['Couch']);
});
