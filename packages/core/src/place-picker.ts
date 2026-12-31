// A list of places to pick from: each under what it is in, and to be searched.
import { byName, choicesByName, placeLine, type OwnPlace } from './own-places';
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
  /** A few words after the name, such as "empty". */
  note?: string;
};

/** The places in `can`, each under what it is in, from A to Z. */
export const placeRows = (places: readonly OwnPlace[], can: readonly OwnPlace[]): PlaceRow[] =>
  choicesByName(places, new Set(can.map((p) => p.id))).map(({ place, depth, allowed }) => ({
    id: place.id,
    name: place.name,
    line: placeLine(places, place.id),
    depth,
    allowed,
    bin: place.kind === 'bin',
  }));

/** Places that are not in anything the list has to show, such as sites. In the order given. */
export const flatRows = (places: readonly { id: string; name: string }[]): PlaceRow[] =>
  places.map(({ id, name }) => ({ id, name, line: name, depth: 0, allowed: true, bin: false }));

/** Places that each say what they are in, outermost first, as one list from A to Z. */
export function rowsInside(
  places: readonly {
    id: string;
    name: string;
    kind: string;
    parents: readonly { id: string; name: string }[];
    note?: string;
  }[],
): PlaceRow[] {
  type Row = Omit<PlaceRow, 'depth'>;
  const under = new Map<string | undefined, Map<string, Row>>();
  const put = (parent: string | undefined, row: Row) => {
    const rows = under.get(parent) ?? new Map<string, Row>();
    // One that can be picked can also have others in it.
    if (row.allowed || !rows.has(row.id)) rows.set(row.id, row);
    under.set(parent, rows);
  };
  for (const { id, name, kind, parents, note } of places) {
    const way = [...parents, { id, name }];
    way.forEach((p, i) => {
      const line = way
        .slice(0, i + 1)
        .map((w) => w.name)
        .reverse()
        .join(', ');
      const last = i === way.length - 1;
      put(way[i - 1]?.id, {
        id: p.id,
        name: p.name,
        line,
        allowed: last,
        bin: last && kind === 'bin',
        note: last ? note : undefined,
      });
    });
  }
  const down = (parent: string | undefined, depth: number): PlaceRow[] =>
    [...(under.get(parent)?.values() ?? [])]
      .sort((a, b) => byName.compare(a.name, b.name))
      .flatMap((row) => [{ ...row, depth }, ...down(row.id, depth + 1)]);
  return down(undefined, 0);
}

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
