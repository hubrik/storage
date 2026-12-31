import {
  ALL_STUFF,
  STUFF_SORTS,
  THING_TAGS,
  type CustomerGroup,
  type SizeCategory,
  type StuffFilters,
  type StuffNeed,
  type StuffPlace,
  type StuffSort,
} from '@storage/core';
import { STUFF_GROUPS } from '@storage/api';
import { z } from 'zod';

/** What is typed and picked on My stuff. It is in the address, so that Back and a bookmark keep it. */
export type StuffView = {
  q: string;
  filters: StuffFilters;
  sort: StuffSort;
  view: 'photos' | 'list';
};

/** "No category yet" is an empty slug, which would not show in an address. */
const NO_KIND = 'none';
const PLACES = ['bin', 'shelf', 'spot', 'own', 'not_here'] satisfies StuffPlace[];
const SIZES = ['small', 'medium', 'large', 'oversized'] satisfies SizeCategory[];
const NEEDS = ['details', 'long_stored', 'posted', 'still_posted'] satisfies StuffNeed[];

const only = <T extends string>(known: readonly T[], given: string[]) =>
  known.filter((k) => given.includes(k));

/** Anything odd in the address is left out. */
export function readStuffView(params: URLSearchParams): StuffView {
  const groups = STUFF_GROUPS.map((g) => g.key);
  const group: 'all' | CustomerGroup = z.enum(groups).catch('all').parse(params.get('show'));
  return {
    q: (params.get('q') ?? '').slice(0, 100),
    filters: {
      ...ALL_STUFF,
      group,
      kinds: params.getAll('kind').map((k) => (k === NO_KIND ? '' : k)),
      types: params.getAll('type').map((t) => t.slice(0, 60)),
      places: only(PLACES, params.getAll('place')),
      sizes: only(SIZES, params.getAll('size')),
      needs: only(NEEDS, params.getAll('need')),
      tags: only(THING_TAGS, params.getAll('tag')),
      owners: params.getAll('whose').map((w) => w.slice(0, 60)),
    },
    sort: z
      .enum(STUFF_SORTS.map((s) => s.key))
      .catch('category')
      .parse(params.get('sort')),
    view: params.get('view') === 'list' ? 'list' : 'photos',
  };
}

/** The address without what is as usual. `of` is whose things they are, when not their own. */
export function stuffAddress({ q, filters, sort, view }: StuffView, of?: string): string {
  const params = new URLSearchParams();
  if (of) params.set('of', of);
  if (q.trim()) params.set('q', q.trim());
  if (filters.group !== 'all') params.set('show', filters.group);
  filters.kinds.forEach((k) => params.append('kind', k || NO_KIND));
  filters.types.forEach((t) => params.append('type', t));
  filters.places.forEach((p) => params.append('place', p));
  filters.sizes.forEach((s) => params.append('size', s));
  filters.needs.forEach((n) => params.append('need', n));
  filters.tags.forEach((t) => params.append('tag', t));
  filters.owners.forEach((w) => params.append('whose', w));
  if (sort !== 'category') params.set('sort', sort);
  if (view !== 'photos') params.set('view', view);
  return params.size > 0 ? `/stuff?${params}` : '/stuff';
}
