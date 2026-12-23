// Making a picture smaller, without any library, so that it can be tested outside the edge runtime.
export type Picture = { width: number; height: number; data: Uint8Array };

/** Each new pixel is the average of the ones it replaces. RGBA. Never makes a picture bigger. */
export function shrink(from: Picture, maxEdge: number): Picture {
  const scale = Math.min(1, maxEdge / Math.max(from.width, from.height));
  const width = Math.max(1, Math.round(from.width * scale));
  const height = Math.max(1, Math.round(from.height * scale));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const top = Math.floor((y * from.height) / height);
    const bottom = Math.max(top + 1, Math.floor(((y + 1) * from.height) / height));
    for (let x = 0; x < width; x++) {
      const left = Math.floor((x * from.width) / width);
      const right = Math.max(left + 1, Math.floor(((x + 1) * from.width) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let v = top; v < bottom; v++) {
        for (let u = left; u < right; u++) {
          const at = (v * from.width + u) * 4;
          r += from.data[at]!;
          g += from.data[at + 1]!;
          b += from.data[at + 2]!;
        }
      }
      const n = (bottom - top) * (right - left);
      const to = (y * width + x) * 4;
      data[to] = Math.round(r / n);
      data[to + 1] = Math.round(g / n);
      data[to + 2] = Math.round(b / n);
      data[to + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Where a photo's small copy is, in the same bucket as the photo. */
export const smallPathOf = (path: string) => `${path}.small.jpg`;
