import {
  levelOf,
  ownPlacesIn,
  placeSizeText,
  PLACE_KIND,
  placeNeedsLabel,
  thingsInside,
  type OwnPlace,
} from '@storage/core';
import Link from 'next/link';

/** Every place under what it is in, as in the back office: floors, areas, shelves and bins at once. */
export function PlaceTree({
  places,
  parentId = null,
}: {
  places: OwnPlace[];
  parentId?: string | null;
}) {
  const inside = ownPlacesIn(places, parentId);
  if (inside.length === 0) return null;
  return (
    <ul
      className={
        parentId ? 'flex flex-col' : 'mt-4 rounded-xl border border-line bg-white p-4 sm:p-5'
      }
    >
      {inside.map((p) => {
        const things = thingsInside(places, p.id);
        const level = levelOf(places, p);
        const size = placeSizeText(p.kind, p);
        return (
          <li key={p.id} className={parentId ? 'ml-1 border-l border-line pl-4' : ''}>
            <div className="flex flex-wrap items-center gap-x-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                {PLACE_KIND[p.kind]}
              </span>
              <Link
                href={`/places/${p.id}`}
                className="flex min-h-11 items-center font-semibold underline"
              >
                {p.name}
              </Link>
              <span className="text-sm text-muted">
                {things === 0 ? 'Empty' : `${things} ${things === 1 ? 'thing' : 'things'}`}
              </span>
              {level && <span className="text-sm text-muted">Level {level}</span>}
              {size && <span className="text-sm text-muted">{size}</span>}
              {p.label && (
                <span className="font-mono text-xs text-muted">
                  {p.label.slice(0, 4)} {p.label.slice(4)}
                </span>
              )}
              {placeNeedsLabel(p) && <span className="text-xs text-sale">Needs a label</span>}
            </div>
            <PlaceTree places={places} parentId={p.id} />
          </li>
        );
      })}
    </ul>
  );
}
