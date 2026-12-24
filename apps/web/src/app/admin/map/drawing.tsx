import type { SiteMapPlace } from '@storage/api';
import { binBoxes, shelfPlaceBox, type MapDoor, type Rect, type Size } from '@storage/core';
import { gridOf, placesIn, roomLayout, usageText } from '@/lib/site-map';

/** Wraps a part of the drawing, to make it a link. */
export type Wrap = (place: SiteMapPlace, drawing: React.ReactNode) => React.ReactNode;
const asIs: Wrap = (_place, drawing) => drawing;

/** The size of a name that fits a box, in inches. */
function fontFor(text: string, width: number, height: number, max: number): number {
  return Math.min(max, height * 0.62, (width * 0.92) / (Math.max(text.length, 1) * 0.6));
}

function BinBox({
  place,
  rect,
  selected,
  named = true,
}: {
  place: SiteMapPlace;
  rect: Rect;
  selected?: boolean;
  named?: boolean;
}) {
  const size = fontFor(place.name, rect.width, rect.depth, Math.max(5, rect.depth * 0.25));
  const inset = Math.min(rect.width, rect.depth) * 0.04;
  return (
    <>
      <rect
        x={rect.x + inset}
        y={rect.y + inset}
        width={rect.width - 2 * inset}
        height={rect.depth - 2 * inset}
        rx={0.8}
        vectorEffect="non-scaling-stroke"
        strokeDasharray={place.in_use || selected ? undefined : '4 3'}
        className={
          selected
            ? 'fill-ink stroke-ink'
            : place.in_use
              ? 'fill-green-light stroke-green-dark'
              : 'fill-white stroke-field'
        }
      />
      {named && (
        <text
          x={rect.x + rect.width / 2}
          y={rect.y + rect.depth / 2}
          fontSize={size}
          textAnchor="middle"
          dominantBaseline="central"
          className={`font-semibold ${selected ? 'fill-white' : 'fill-ink'}`}
        >
          {place.name}
        </text>
      )}
    </>
  );
}

function Shelf({
  places,
  place,
  rect,
  selectedId,
  wrap,
  named,
}: {
  places: readonly SiteMapPlace[];
  place: SiteMapPlace;
  rect: Rect;
  selectedId?: string;
  wrap: Wrap;
  named: boolean;
}) {
  const bins = placesIn(places, place.id);
  const strip = named ? Math.min(6, rect.depth * 0.3) : 0;
  const selected = place.id === selectedId;
  const area = {
    x: rect.x,
    y: rect.y + strip,
    width: rect.width,
    depth: rect.depth - strip,
  };
  const grid = gridOf(places, place);
  const even = binBoxes(bins.length, area);
  const boxes = bins.map((bin, i) => {
    const at = grid?.places[bin.id];
    return grid && at ? shelfPlaceBox(grid, at, area) : even[i]!;
  });
  return (
    <>
      {wrap(
        place,
        <>
          <rect
            x={rect.x}
            y={rect.y}
            width={rect.width}
            height={rect.depth}
            vectorEffect="non-scaling-stroke"
            className="fill-paper stroke-ink-soft"
          />
          {named && (
            <>
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.width}
                height={strip}
                className={
                  selected ? 'fill-ink' : place.zone === 'front' ? 'fill-sale-tint' : 'fill-line'
                }
              />
              <text
                x={rect.x + rect.width / 2}
                y={rect.y + strip / 2}
                fontSize={fontFor(place.name, rect.width, strip * 1.3, 4.5)}
                textAnchor="middle"
                dominantBaseline="central"
                className={`font-semibold ${selected ? 'fill-white' : 'fill-ink'}`}
              >
                {place.name}
              </text>
              {bins.length === 0 && (
                <text
                  x={rect.x + rect.width / 2}
                  y={rect.y + strip + (rect.depth - strip) / 2}
                  fontSize={fontFor('no bins', rect.width, rect.depth - strip, 4)}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="fill-muted"
                >
                  no bins
                </text>
              )}
            </>
          )}
        </>,
      )}
      {bins.map((bin, i) => (
        <g key={bin.id}>
          {wrap(
            bin,
            <BinBox place={bin} rect={boxes[i]!} selected={bin.id === selectedId} named={named} />,
          )}
        </g>
      ))}
    </>
  );
}

function Locker({
  places,
  place,
  rect,
}: {
  places: readonly SiteMapPlace[];
  place: SiteMapPlace;
  rect: Rect;
}) {
  const { placed } = roomLayout(places, place);
  const summary = usageText(places, place);
  const size = fontFor(place.name, rect.width, rect.depth / 3, 16);
  const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.depth / 2 };
  return (
    <>
      <rect x={rect.x} y={rect.y} width={rect.width} height={rect.depth} className="fill-white" />
      <g opacity={0.55}>
        {placed.map((p) => (
          <Piece
            key={p.place.id}
            places={places}
            place={p.place}
            rect={{ ...p, x: rect.x + p.x, y: rect.y + p.y }}
            named={false}
          />
        ))}
      </g>
      <Walls rect={rect} door={place.door} />
      <g
        textAnchor="middle"
        dominantBaseline="central"
        paintOrder="stroke"
        strokeWidth={size / 3}
        strokeLinejoin="round"
        className="stroke-white"
      >
        <text x={centre.x} y={centre.y - size * 0.4} fontSize={size} className="fill-ink font-bold">
          {place.name}
        </text>
        <text
          x={centre.x}
          y={centre.y + size * 0.65}
          fontSize={fontFor(summary, rect.width, rect.depth / 3, size * 0.55)}
          className="fill-ink-soft"
        >
          {summary}
        </text>
      </g>
    </>
  );
}

/** One place in a room, with whatever is in it. */
export function Piece({
  places,
  place,
  rect,
  selectedId,
  wrap = asIs,
  named = true,
}: {
  places: readonly SiteMapPlace[];
  place: SiteMapPlace;
  rect: Rect;
  selectedId?: string;
  wrap?: Wrap;
  named?: boolean;
}) {
  if (place.kind === 'locker')
    return wrap(place, <Locker places={places} place={place} rect={rect} />);
  if (place.kind === 'shelf')
    return (
      <Shelf
        places={places}
        place={place}
        rect={rect}
        selectedId={selectedId}
        wrap={wrap}
        named={named}
      />
    );
  return wrap(
    place,
    <BinBox place={place} rect={rect} selected={place.id === selectedId} named={named} />,
  );
}

const DOOR = 36;

/** The outside walls, with an opening where the door is. */
export function Walls({
  rect,
  door,
  named = false,
}: {
  rect: Rect;
  door: MapDoor | null;
  named?: boolean;
}) {
  const { x, y, width, depth } = rect;
  const across = door === 'top' || door === 'bottom';
  const half = Math.min(DOOR, (across ? width : depth) * 0.6) / 2;
  const mid = { x: x + width / 2, y: y + depth / 2 };
  const wall = { x: door === 'right' ? x + width : x, y: door === 'bottom' ? y + depth : y };
  const size = Math.min(8, Math.max(5, width / 60));
  const label = across
    ? { x: mid.x, y: wall.y + (door === 'top' ? -size : size) }
    : { x: wall.x + (door === 'left' ? -size : size), y: mid.y };
  return (
    <g className="pointer-events-none">
      <rect
        x={x}
        y={y}
        width={width}
        height={depth}
        strokeWidth={3}
        vectorEffect="non-scaling-stroke"
        className="fill-none stroke-ink"
      />
      {door && (
        <line
          {...(across
            ? { x1: mid.x - half, x2: mid.x + half, y1: wall.y, y2: wall.y }
            : { x1: wall.x, x2: wall.x, y1: mid.y - half, y2: mid.y + half })}
          strokeWidth={5}
          vectorEffect="non-scaling-stroke"
          className="stroke-green-light"
        />
      )}
      {door && named && (
        <text
          {...label}
          fontSize={size}
          textAnchor="middle"
          dominantBaseline="central"
          transform={across ? undefined : `rotate(-90 ${label.x} ${label.y})`}
          className="fill-green-dark font-semibold"
        >
          Door
        </text>
      )}
    </g>
  );
}

/** Room around the plan for the walls and the word "Door". */
export function viewBox(room: Size): string {
  const pad = 10;
  return `${-pad} ${-pad} ${room.width + 2 * pad} ${room.depth + 2 * pad}`;
}

export const SHEET = 'h-auto max-h-[68vh] w-full min-w-[36rem] select-none';
