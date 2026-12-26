// How big a place is: a bin in inches, a room in feet, as people measure them. Kept in inches.
import type { MapKind } from './site-map';
import { feetToInches, inchesToFeet, MAP_MAX } from './site-map';

/** Inches. The width and depth are both known, or neither. */
export type PlaceSize = { width: number | null; depth: number | null; height: number | null };
export type SizeUnit = 'in' | 'ft';

export const isRoom = (kind: string): boolean => ['site', 'floor', 'locker'].includes(kind);

export const sizeUnit = (kind: MapKind): SizeUnit => (isRoom(kind) ? 'ft' : 'in');
export const UNIT_WORD: Record<SizeUnit, string> = { in: 'inches', ft: 'feet' };

/** What goes in the fields to change it. */
export function sizeFields(kind: MapKind, size: PlaceSize) {
  const shown = (inches: number | null) =>
    inches === null ? '' : String(sizeUnit(kind) === 'ft' ? inchesToFeet(inches) : inches);
  return { width: shown(size.width), depth: shown(size.depth), height: shown(size.height) };
}
export type SizeFields = ReturnType<typeof sizeFields>;

/** "24 × 18 × 12 in" (width, depth, height). Null when nobody has measured it. */
export function placeSizeText(kind: MapKind, size: PlaceSize): string | null {
  const { width, depth, height } = sizeFields(kind, size);
  const unit = sizeUnit(kind);
  if (width && depth) return `${[width, depth, height].filter(Boolean).join(' × ')} ${unit}`;
  return height ? `${height} ${unit} high` : null;
}

/** What was typed, in inches, or what is wrong with it. Empty fields clear the size. */
export function parseSize(
  kind: MapKind,
  typed: SizeFields,
): { ok: true; size: PlaceSize } | { ok: false; message: string } {
  const feet = sizeUnit(kind) === 'ft';
  const size: PlaceSize = { width: null, depth: null, height: null };
  for (const side of ['width', 'depth', 'height'] as const) {
    // Some keyboards have a comma where others have a point.
    const text = typed[side].trim().replace(',', '.');
    if (!text) continue;
    const value = /^\d*\.?\d+$|^\d+\.$/.test(text) ? Number(text) : NaN;
    const inches = feet ? feetToInches(value) : Math.round(value);
    if (!Number.isFinite(inches))
      return {
        ok: false,
        message: `Type the ${side} as a number, such as ${feet ? '10.5' : '24'}.`,
      };
    if (inches < 1) return { ok: false, message: `The ${side} is too small.` };
    if (inches > MAP_MAX) return { ok: false, message: `The ${side} is too big.` };
    size[side] = inches;
  }
  if ((size.width === null) !== (size.depth === null))
    return { ok: false, message: 'Type both the width and the depth.' };
  return { ok: true, size };
}
