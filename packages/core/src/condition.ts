import { z } from 'zod';

export const itemConditionSchema = z.enum(['like_new', 'very_good', 'good', 'worn']);
export type ItemCondition = z.infer<typeof itemConditionSchema>;

const MEANINGS: Record<ItemCondition, { label: string; meaning: string }> = {
  like_new: { label: 'Like new', meaning: 'Hardly used. No marks you would notice.' },
  very_good: { label: 'Very good', meaning: 'Used with care. A few light marks up close.' },
  good: { label: 'Good', meaning: 'Clearly used. Marks or scuffs you can see.' },
  worn: { label: 'Worn', meaning: 'Heavy wear or a fault. Read the notes before you buy.' },
};

export function conditionInfo(condition: ItemCondition) {
  return MEANINGS[condition];
}

/** The four grades, best first. Staff pick one by these words and buyers read the same ones. */
export const ITEM_CONDITIONS = itemConditionSchema.options.map((key) => ({
  key,
  ...MEANINGS[key],
}));

/** "Good. Scratches on the base.", for the text of a post on another site. */
export function conditionText(condition: ItemCondition, note: string | null): string {
  const label = conditionInfo(condition).label;
  return note?.trim() ? `${label}. ${note.trim()}` : `${label}.`;
}

export type Measurements = {
  width_cm: number | null;
  depth_cm: number | null;
  height_cm: number | null;
};

/** "60 cm wide, 20.5 cm deep (24 × 8 in)"; null when nothing was measured. */
export function sizeText(m: Measurements): string | null {
  const known = (
    [
      [m.width_cm, 'wide'],
      [m.depth_cm, 'deep'],
      [m.height_cm, 'high'],
    ] as const
  ).filter((p): p is [number, 'wide' | 'deep' | 'high'] => p[0] != null);
  if (known.length === 0) return null;
  const cm = known.map(([n, side]) => `${n} cm ${side}`).join(', ');
  // Under an inch still reads as something.
  const inches = known.map(([n]) => Math.max(1, Math.round(n / 2.54))).join(' × ');
  return `${cm} (${inches} in)`;
}
