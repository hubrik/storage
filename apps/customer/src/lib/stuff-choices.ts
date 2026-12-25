// The words for each filter on Stuff.
import type { Category } from '@storage/api';
import {
  SIZE_LABELS,
  type SizeCategory,
  type StuffFilters,
  type StuffNeed,
  type StuffPlace,
} from '@storage/core';

export type Part = Exclude<keyof StuffFilters, 'group'>;
export type Choice = { key: string; label: string };

const NEEDS: { key: StuffNeed; label: string }[] = [
  { key: 'details', label: 'Details missing' },
  { key: 'long_stored', label: 'Stored over 6 months' },
];
const PLACES: { key: StuffPlace; label: string }[] = [
  { key: 'bin', label: 'In a bin' },
  { key: 'shelf', label: 'On a shelf' },
  { key: 'spot', label: 'In an oversized spot' },
  { key: 'own', label: 'In your own places' },
  { key: 'not_here', label: 'Not here yet' },
];
const SIZES = (Object.keys(SIZE_LABELS) as SizeCategory[]).map((key) => ({
  key,
  label: SIZE_LABELS[key],
}));

export const stuffChoices = (
  categories: Category[],
): { part: Part; title: string; choices: Choice[] }[] => [
  { part: 'needs', title: 'Worth a look', choices: NEEDS },
  {
    part: 'kinds',
    title: 'Category',
    choices: [
      ...categories.map((c) => ({ key: c.slug, label: c.name })),
      { key: '', label: 'No category yet' },
    ],
  },
  { part: 'places', title: 'Where it is', choices: PLACES },
  { part: 'sizes', title: 'Size', choices: SIZES },
];

/** Puts a choice on, or takes it off. */
export function toggle(f: StuffFilters, part: Part, key: string): StuffFilters {
  const on: string[] = f[part];
  const next = on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
  return { ...f, [part]: next };
}
