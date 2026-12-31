// A list of places to pick from: each under what it is in, and to be searched.
import { findThings, searchable } from './stuff-search';

/** A place in the list, right after what it is in and how deep that is. */
export type PlaceRow = {
  id: string;
  name: string;
  /** With all it is in: "Bin 3, Left shelf, Crawlspace, Home". */
  line: string;
  depth: number;
  /** Otherwise it only says what the ones under it are in. */
  allowed: boolean;
  bin: boolean;
  /** Whose it is, when that has to be said. */
  whose?: string;
};

/** The wanted ones, with what they are in. */
export function rowsWith<R extends PlaceRow>(rows: readonly R[], wanted: (row: R) => boolean): R[] {
  const kept: R[] = [];
  let under = 0;
  for (const row of [...rows].reverse()) {
    if (!wanted(row) && row.depth >= under) continue;
    kept.push(row);
    under = row.depth;
  }
  return kept.reverse();
}

/**
 * The ones with every word typed, in the name or in what they are in. `found` has those that can be
 * picked, `rows` also what they are in. The name of a whole place alone does not find all inside it:
 * "Grace" is not everything in "Home of Grace".
 */
export function findPlaces<R extends PlaceRow>(
  query: string,
  rows: readonly R[],
): { rows: R[]; found: R[] } {
  const words = query.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { rows: [...rows], found: rows.filter((r) => r.allowed) };

  const whole = rows.map((row) => ({ id: row.id, find: searchable([row.line, row.whose]) }));
  const names: string[] = [];
  const within = rows.map((row) => {
    names.splice(row.depth, Infinity, row.name);
    return { id: row.id, find: searchable(row.depth === 0 ? [row.name] : names.slice(1)) };
  });
  const nearby = new Set(words.flatMap((w) => findThings(w, within).found.map((r) => r.id)));
  const all = new Set(findThings(query, whole).found.map((r) => r.id));
  const found = rows.filter((r) => r.allowed && all.has(r.id) && nearby.has(r.id));
  const ids = new Set(found.map((r) => r.id));
  return { rows: rowsWith(rows, (r) => ids.has(r.id)), found };
}
