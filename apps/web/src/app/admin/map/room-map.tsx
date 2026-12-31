import type { SiteMapPlace } from '@storage/api';
import Link from 'next/link';
import { mapHref, placesIn, roomLayout, usageText, type MapHome } from '@/lib/site-map';
import { Piece, SHEET, viewBox, Walls, type Wrap } from './drawing';

/** A room drawn from above, where each part opens. */
export function RoomMap({
  places,
  room,
  place,
  brief = false,
  home,
}: {
  places: SiteMapPlace[];
  room: SiteMapPlace;
  place: SiteMapPlace;
  /** One of several floors: the drawing, without the explanation and the key. */
  brief?: boolean;
  home?: MapHome;
}) {
  const layout = roomLayout(places, room);
  const stacks = placesIn(places, room.id).some((p) => (p.levels ?? 1) > 1);
  const link: Wrap = (p, drawing) => (
    <Link
      href={mapHref(p.id, false, home)}
      // On the map in the back office the map stays; a customer's place has a page of its own.
      scroll={home === 'own'}
      prefetch={false}
      // The words as they are drawn, or a name with what its colour says.
      aria-label={
        p.kind === 'bin' || p.kind === 'spot'
          ? `${p.name}, ${p.in_use ? 'in use' : 'free'}`
          : `${p.name} ${usageText(places, p)}`
      }
      aria-current={p.id === place.id ? 'true' : undefined}
    >
      {drawing}
    </Link>
  );
  return (
    <>
      {!brief && (
        <p className="text-sm text-muted">
          {room.width === null
            ? `Seen from above. Nobody has measured ${room.name} yet, so this is a sketch: use Arrange to put everything where it really is.`
            : 'Seen from above, to scale.'}{' '}
          Tap anything to see what is in it.
          {stacks &&
            ' Bins above each other are drawn side by side: tap a locker to see its levels.'}
        </p>
      )}
      <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-white p-3">
        <svg
          viewBox={viewBox(layout.room)}
          className={SHEET}
          role="group"
          aria-label={`Map of ${room.name}`}
        >
          {layout.placed.map((p) => (
            <Piece
              key={p.place.id}
              places={places}
              place={p.place}
              rect={p}
              selectedId={place.id}
              wrap={link}
            />
          ))}
          <Walls
            rect={{ x: 0, y: 0, ...layout.room }}
            door={room.door}
            cutouts={room.cutouts}
            named
          />
        </svg>
      </div>
      {!brief && (
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          <Key className="border-green-dark bg-green-light">In use</Key>
          <Key className="border-dashed border-field bg-white">Free</Key>
          {home !== 'own' && room.kind === 'locker' && (
            <Key className="border-ink-soft bg-sale-tint">Front pick locker</Key>
          )}
        </ul>
      )}
      {layout.unplaced.length > 0 && (
        <p className="mt-2 text-sm text-sale">
          No space on the map for {layout.unplaced.map((p) => p.name).join(', ')}. Use Arrange to
          make room.
        </p>
      )}
    </>
  );
}

function Key({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden className={`size-4 rounded-sm border ${className}`} />
      {children}
    </li>
  );
}
