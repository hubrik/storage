'use client';
// A room at an angle, with its shelves and bins as blocks, as in the customer app. A click on one opens
// it. One can be lit up.
import type { SiteMapPlace } from '@storage/api';
import {
  around,
  bestTurn,
  nameSpots,
  placeNear,
  room3d,
  type Face,
  type Look,
  type Point,
  type Turn,
} from '@storage/core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

/** Around the drawing, so that names at the edge fit. */
const PAD = 16;
/** The most it takes up, before "Closer". */
const MOST = { width: 900, height: 560 };
const CLOSER = 2.4;
/** How far beside a small block a finger may land. */
const REACH = 12;
/** The names are this much larger than on a phone, to be easy to hit. */
const LARGER = 1.2;

const LOOK: Record<Look, string> = {
  floor: 'paper',
  wall: 'sold-tint',
  door: 'green-light',
  area: 'white',
  shelf: 'field',
  bin: 'white',
  full: 'green-tint',
  spot: 'line-strong',
};
const LIGHT = { top: 100, left: 90, right: 80 } as const;
const paint = (face: Face, lit: boolean) =>
  `color-mix(in srgb, var(--color-${lit ? 'sale' : LOOK[face.look]}) ${LIGHT[face.side]}%, black)`;

const tool = 'flex min-h-11 items-center px-3 font-semibold text-green underline';

export function MapPicture({
  map,
  heights,
  room,
  highlight,
}: {
  map: SiteMapPlace[];
  /** In inches, of the places that have one. The map does not have them. */
  heights: Record<string, number>;
  room: SiteMapPlace;
  /** The one to light up. */
  highlight?: string;
}) {
  const router = useRouter();
  /** How wide the sheet is. Nothing is known about that on the server. */
  const [sheet, setSheet] = useState(0);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const watch = new ResizeObserver(() => setSheet(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const first = useMemo(
    () => (highlight ? bestTurn(map, room, (id) => heights[id] ?? null, highlight) : 0),
    [map, room, heights, highlight],
  );
  const [turned, setTurned] = useState(0);
  const [closer, setCloser] = useState(false);
  const turn = ((first + turned) % 4) as Turn;
  const scene = useMemo(
    () => room3d(map, room, (id) => heights[id] ?? null, turn),
    [map, room, heights, turn],
  );
  const names = new Map(map.map((p) => [p.id, p.name]));

  const { bounds } = scene;
  const whole = Math.min(
    sheet,
    MOST.width,
    ((MOST.height - 2 * PAD) * bounds.width) / bounds.depth + 2 * PAD,
  );
  const width = closer ? whole * CLOSER : whole;
  /** Pixels to an inch. */
  const scale = Math.max(0, (width - 2 * PAD) / bounds.width);
  const height = bounds.depth * scale + 2 * PAD;
  const at = (p: Point): Point => ({
    x: PAD + (p.x - bounds.x) * scale,
    y: PAD + (p.y - bounds.y) * scale,
  });
  const corners = (f: Face) =>
    f.points
      .map(at)
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
  const lit = scene.faces.filter((f) => f.placeId !== null && f.placeId === highlight);
  const litPlace = lit.length > 0 ? map.find((p) => p.id === highlight) : undefined;
  const litBox = lit.length > 0 ? around(lit.flatMap((f) => f.points).map(at)) : undefined;
  const spots = nameSpots(
    [
      ...(litPlace && litBox
        ? [{ place: litPlace, at: { x: litBox.left + litBox.wide / 2, y: litBox.top }, lit: true }]
        : []),
      ...scene.pieces
        .filter((p) => p.place.id !== highlight)
        .map((p) => ({ place: p.place, at: at(p.at), lit: false })),
    ],
    { width, height },
    LARGER,
    litBox,
  );

  /** What is lit up in the middle, or else the middle of the room. */
  const middle = litBox
    ? { x: litBox.left + litBox.wide / 2, y: litBox.top + litBox.high / 2 }
    : { x: width / 2, y: height / 2 };
  const high = closer ? Math.min(height, Math.max(height / CLOSER, 320)) : height;
  const start = { left: middle.x - sheet / 2, top: middle.y - high / 2 };
  const window = useRef<HTMLDivElement>(null);
  // For each side and size, not when something else on the page changes.
  useLayoutEffect(() => {
    window.current?.scrollTo(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, closer, sheet]);

  const drawn = (f: Face, i: number) => (
    <polygon
      key={i}
      points={corners(f)}
      style={{ fill: paint(f, f.placeId !== null && f.placeId === highlight) }}
      className={`${f.look === 'floor' ? '' : 'stroke-ink'} ${f.placeId ? 'cursor-pointer' : ''}`}
      strokeOpacity={f.look === 'wall' ? 0.25 : 0.55}
      strokeWidth={0.6}
      strokeLinejoin="round"
    >
      {f.placeId && <title>{names.get(f.placeId)}</title>}
    </polygon>
  );
  const open = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const id = placeNear(
      scene.faces,
      {
        x: (e.clientX - box.left - PAD) / scale + bounds.x,
        y: (e.clientY - box.top - PAD) / scale + bounds.y,
      },
      REACH / scale,
    );
    if (id) router.push(`/places/${id}`);
  };

  return (
    <div
      role="group"
      aria-label={`3D map of ${room.name}`}
      className="mt-3 overflow-hidden rounded-xl border border-line bg-white"
    >
      <div ref={measure}>
        {sheet === 0 ? (
          <div
            style={{
              aspectRatio: `${bounds.width} / ${bounds.depth}`,
              maxHeight: MOST.height,
            }}
          />
        ) : (
          <div
            ref={window}
            className={closer ? 'overflow-auto' : 'overflow-hidden'}
            style={{ height: high }}
          >
            <div className="relative mx-auto" style={{ width, height }}>
              {/* The names are the links for the keyboard and a screen reader. */}
              <svg
                width={width}
                height={height}
                aria-hidden
                data-testid="map-3d"
                onClick={open}
                className="select-none"
              >
                {scene.faces.filter((f) => f.placeId === null).map(drawn)}
                {scene.edges.map((e, i) => {
                  const [from, to] = [at(e.from), at(e.to)];
                  return (
                    <line
                      key={i}
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      className={e.door ? 'stroke-green-light' : 'stroke-ink'}
                      strokeWidth={e.door ? 5 : 2}
                      strokeLinecap="round"
                    />
                  );
                })}
                {scene.faces.filter((f) => f.placeId !== null).map(drawn)}
                {/* Its outline once more, through whatever stands in front of it. */}
                {lit.map((f, i) => (
                  <polygon
                    key={`lit ${i}`}
                    points={corners(f)}
                    fill="none"
                    className="pointer-events-none stroke-sale"
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                  />
                ))}
              </svg>
              {spots.map(({ place, left, top, wide, high: tall, lit: on }) => (
                <Link
                  key={place.id}
                  href={`/places/${place.id}`}
                  prefetch={false}
                  aria-current={on ? 'true' : undefined}
                  style={{ left, top, width: wide, height: tall }}
                  className={`absolute flex items-center justify-center rounded-md border text-[13px] font-semibold ${on ? 'z-10 border-sale bg-sale text-white' : 'border-line-strong bg-white hover:border-ink'}`}
                >
                  <span className="truncate px-1">{place.name}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-2">
        <button
          type="button"
          aria-label={`Turn ${room.name}`}
          onClick={() => setTurned(turned + 1)}
          className={tool}
        >
          Turn
        </button>
        <button
          type="button"
          aria-label={closer ? `Show all of ${room.name}` : `Closer to ${room.name}`}
          onClick={() => setCloser(!closer)}
          className={tool}
        >
          {closer ? 'Show all' : 'Closer'}
        </button>
      </div>
    </div>
  );
}
