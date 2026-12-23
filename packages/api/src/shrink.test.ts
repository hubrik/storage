import { describe, expect, it } from 'vitest';
import { shrink } from '../../../supabase/functions/_shared/shrink';

const picture = (width: number, height: number, at: (x: number, y: number) => number[]) => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...at(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
};

describe('shrink', () => {
  it('fits the longest side and keeps the shape', () => {
    const grey = () => [120, 120, 120];
    expect(shrink(picture(160, 120, grey), 64)).toMatchObject({ width: 64, height: 48 });
    expect(shrink(picture(120, 160, grey), 64)).toMatchObject({ width: 48, height: 64 });
    expect(shrink(picture(300, 1, grey), 64)).toMatchObject({ width: 64, height: 1 });
  });

  it('leaves a small picture as it is', () => {
    const small = picture(3, 2, (x, y) => [x * 10, y * 10, 5]);
    expect(shrink(small, 64)).toEqual(small);
  });

  it('averages, and uses every pixel', () => {
    const checks = picture(4, 4, (x, y) => ((x + y) % 2 ? [200, 100, 0] : [0, 100, 50]));
    expect([...shrink(checks, 2).data.slice(0, 4)]).toEqual([100, 100, 25, 255]);
    const halves = picture(10, 5, (x) => (x < 5 ? [255, 0, 0] : [0, 0, 255]));
    const out = shrink(halves, 4);
    expect([...out.data.slice(0, 3)]).toEqual([255, 0, 0]);
    expect([...out.data.slice(12, 15)]).toEqual([0, 0, 255]);
  });
});
