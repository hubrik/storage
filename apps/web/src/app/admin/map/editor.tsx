'use client';
import Link from 'next/link';
import { useRef, useState, useTransition } from 'react';
import type { MapPlan, SiteMapPlace } from '@storage/api';
import {
  CORNERS,
  DEFAULT_SIZE,
  feetToInches,
  inchesToFeet,
  MAP_MAX,
  MAP_STEP,
  moveInside,
  overlaps,
  resizeInside,
  roomParts,
  smallestRoom,
  type MapDoor,
  type Rect,
  type Size,
} from '@storage/core';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { mapHref, onPlan, placesIn, roomLayout, type MapHome } from '@/lib/site-map';
import { Piece, SHEET, viewBox, Walls } from './drawing';

const input = 'min-h-10 w-24 rounded-lg border border-line-strong bg-white px-2 text-sm';
const button = 'min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold';
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-MAP_STEP, 0],
  ArrowRight: [MAP_STEP, 0],
  ArrowUp: [0, -MAP_STEP],
  ArrowDown: [0, MAP_STEP],
};

const feet = (s: Size) => `${inchesToFeet(s.width)} by ${inchesToFeet(s.depth)} feet`;

/** A size in feet. Used once the person leaves the field, so half-typed numbers do nothing. */
function Feet({
  label,
  inches,
  min,
  onChange,
}: {
  label: string;
  inches: number;
  min: number;
  onChange: (inches: number) => void;
}) {
  const commit = (field: HTMLInputElement) => {
    const value = feetToInches(field.valueAsNumber);
    if (Number.isFinite(value) && value >= min && value <= MAP_MAX) onChange(value);
    else field.value = String(inchesToFeet(inches));
  };
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input
        key={inches}
        type="number"
        step="any"
        min={inchesToFeet(min)}
        defaultValue={inchesToFeet(inches)}
        onBlur={(e) => commit(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(e.currentTarget);
        }}
        className={input}
      />
    </label>
  );
}

/** Where the pointer is, in inches on the plan. */
function pointOn(svg: SVGSVGElement | null, e: React.PointerEvent): DOMPoint | null {
  const matrix = svg?.getScreenCTM();
  return matrix ? new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()) : null;
}

/** Dots on the corners of the selected part, to drag it bigger or smaller. */
function Corners({
  rect,
  room,
  min,
  onChange,
}: {
  rect: Rect;
  room: Size;
  min: Size;
  onChange: (rect: Rect) => void;
}) {
  // What it was when the drag began, and how far from the corner it was taken hold of.
  const drag = useRef<{ from: Rect; dx: number; dy: number } | null>(null);
  const end = () => {
    drag.current = null;
  };
  // Typing the width and depth does the same without a pointer.
  return (
    <g aria-hidden>
      {CORNERS.map((corner) => {
        const x = corner.left ? rect.x : rect.x + rect.width;
        const y = corner.top ? rect.y : rect.y + rect.depth;
        // A line without a length is a dot that is the same size at every scale.
        const dot = {
          d: `M${x} ${y}h0`,
          strokeLinecap: 'round',
          vectorEffect: 'non-scaling-stroke',
        } as const;
        return (
          <g
            key={`${corner.top ? 'top' : 'bottom'} ${corner.left ? 'left' : 'right'}`}
            className={`touch-none ${corner.left === corner.top ? 'cursor-nwse-resize' : 'cursor-nesw-resize'}`}
            onPointerDown={(e) => {
              const p = pointOn(e.currentTarget.ownerSVGElement, e);
              if (!p) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { from: rect, dx: p.x - x, dy: p.y - y };
            }}
            onPointerMove={(e) => {
              const p = pointOn(e.currentTarget.ownerSVGElement, e);
              const d = drag.current;
              if (p && d)
                onChange(resizeInside(d.from, room, corner, { x: p.x - d.dx, y: p.y - d.dy }, min));
            }}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <path {...dot} strokeWidth={28} className="stroke-transparent" />
            <path {...dot} strokeWidth={14} className="stroke-green" />
            <path {...dot} strokeWidth={8} className="stroke-white" />
          </g>
        );
      })}
    </g>
  );
}

export function MapEditor({
  places,
  room,
  action,
  home,
}: {
  places: SiteMapPlace[];
  room: SiteMapPlace;
  /** Saves it, and goes back to the map. */
  action: (plan: MapPlan) => Promise<ActionResult>;
  home?: MapHome;
}) {
  const [start] = useState(() => roomLayout(places, room));
  const [size, setSize] = useState<Size>(start.room);
  const [door, setDoor] = useState<MapDoor | null>(room.door);
  const [spots, setSpots] = useState<Record<string, Rect>>(() =>
    Object.fromEntries(
      start.placed.map(({ place, x, y, width, depth }) => [place.id, { x, y, width, depth }]),
    ),
  );
  // The parts that are not in the room. They are moved and sized like everything else.
  const [cuts, setCuts] = useState<Record<string, Rect>>(() =>
    Object.fromEntries(room.cutouts.map((c, i) => [`cut ${i + 1}`, c])),
  );
  const [selectedId, setSelectedId] = useState<string>();
  const [result, setResult] = useState<ActionResult>(null);
  const [saving, startSaving] = useTransition();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);

  const inside = onPlan(places, room.id);
  const selected = inside.find((p) => p.id === selectedId);
  const spot = selected && spots[selected.id];
  const missing = inside.filter((p) => !spots[p.id]);
  const cut = selectedId !== undefined && cuts[selectedId];
  const cutouts = Object.values(cuts);
  /** What a place covers: a locker with a corner missing leaves that corner free. */
  const covers = (p: SiteMapPlace): Rect[] => {
    const rect = spots[p.id];
    if (!rect) return [];
    return roomParts(rect, p.cutouts).map((r) => ({ ...r, x: rect.x + r.x, y: rect.y + r.y }));
  };
  const outside = inside.filter((p) => {
    const rect = spots[p.id];
    return rect && cutouts.some((c) => overlaps(rect, c));
  });
  const clashing = new Set(
    inside.flatMap((a) =>
      inside
        .filter((b) => a.id !== b.id)
        .filter((b) => covers(a).some((x) => covers(b).some((y) => overlaps(x, y))))
        .map((b) => b.id),
    ),
  );

  /** How big a place is before anyone changes it here. */
  const sizeBefore = (p: SiteMapPlace): Size => {
    if (p.width !== null && p.depth !== null) return { width: p.width, depth: p.depth };
    return p.kind === 'locker' ? roomLayout(places, p).room : DEFAULT_SIZE[p.kind];
  };
  /** A locker with corners cut out is resized on its own map, where the corners are. */
  const sizable = (p: SiteMapPlace) => p.kind !== 'locker' || p.cutouts.length === 0;
  const smallest = (p?: SiteMapPlace): Size =>
    p?.kind === 'locker' ? smallestRoom(places, p.id) : { width: MAP_STEP, depth: MAP_STEP };
  const resized = (p: SiteMapPlace, rect: Rect) => {
    const before = sizeBefore(p);
    return p.kind === 'locker' && (rect.width !== before.width || rect.depth !== before.depth);
  };

  /** Dragging snaps to half feet. A typed number is used as it is, to the inch. */
  const put = (id: string, rect: Rect, step?: number) => {
    const set = id in cuts ? setCuts : setSpots;
    set((now) => ({ ...now, [id]: moveInside(rect, size, step) }));
  };
  /** The next corner that is still there, starting at the top left. */
  const cutOut = () => {
    const part = {
      width: Math.max(MAP_STEP, Math.round(size.width / 4 / MAP_STEP) * MAP_STEP),
      depth: Math.max(MAP_STEP, Math.round(size.depth / 4 / MAP_STEP) * MAP_STEP),
    };
    const right = size.width - part.width;
    const bottom = size.depth - part.depth;
    const corners = [
      { x: 0, y: 0 },
      { x: right, y: 0 },
      { x: 0, y: bottom },
      { x: right, y: bottom },
    ].map((corner) => ({ ...corner, ...part }));
    const free = corners.find((c) => !cutouts.some((other) => overlaps(c, other)));
    let n = 1;
    while (`cut ${n}` in cuts) n++;
    setCuts({ ...cuts, [`cut ${n}`]: free ?? { x: 0, y: 0, ...part } });
    setSelectedId(`cut ${n}`);
  };
  const removeCut = (id: string) => {
    setCuts(Object.fromEntries(Object.entries(cuts).filter(([key]) => key !== id)));
    setSelectedId(undefined);
  };
  const resize = (next: Size) => {
    setSize(next);
    const keep = (now: Record<string, Rect>) =>
      Object.fromEntries(Object.entries(now).map(([id, r]) => [id, moveInside(r, next, 1)]));
    setSpots(keep);
    setCuts((now) =>
      keep(
        Object.fromEntries(
          Object.entries(now).map(([id, r]) => [
            id,
            {
              ...r,
              width: Math.min(r.width, next.width),
              depth: Math.min(r.depth, next.depth),
            },
          ]),
        ),
      ),
    );
  };
  const turn = (id: string, r: Rect) => put(id, { ...r, width: r.depth, depth: r.width }, 1);

  const at = (e: React.PointerEvent) => pointOn(svg.current, e);

  const save = () =>
    startSaving(async () => {
      setResult(
        await action({
          roomId: room.id,
          ...size,
          door,
          cutouts,
          places: inside.flatMap((p) => {
            const rect = spots[p.id];
            return rect ? [{ id: p.id, ...rect, resize: resized(p, rect) }] : [];
          }),
        }),
      );
    });

  /** Part of the plan that can be dragged, or moved with the arrow keys. */
  const movable = (
    id: string,
    name: string,
    rect: Rect,
    drawing: React.ReactNode,
    wrong = false,
  ) => (
    <g
      key={id}
      role="button"
      tabIndex={0}
      aria-pressed={id === selectedId}
      aria-label={`${name}, ${inchesToFeet(rect.x)} feet from the left, ${inchesToFeet(rect.y)} feet from the top`}
      className="cursor-move touch-none"
      // The frame drawn around the selected part shows the focus.
      style={{ outline: 'none' }}
      onFocus={() => setSelectedId(id)}
      onPointerDown={(e) => {
        const p = at(e);
        if (!p) return;
        setSelectedId(id);
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id, dx: p.x - rect.x, dy: p.y - rect.y };
      }}
      onPointerMove={(e) => {
        const p = at(e);
        const d = drag.current;
        if (p && d?.id === id) put(id, { ...rect, x: p.x - d.dx, y: p.y - d.dy });
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onKeyDown={(e) => {
        const step = ARROWS[e.key];
        if (!step) return;
        e.preventDefault();
        put(id, { ...rect, x: rect.x + step[0], y: rect.y + step[1] });
      }}
    >
      {drawing}
      {(id === selectedId || wrong) && (
        <rect
          x={rect.x}
          y={rect.y}
          width={rect.width}
          height={rect.depth}
          strokeWidth={4}
          vectorEffect="non-scaling-stroke"
          className={`fill-transparent ${wrong ? 'stroke-danger' : 'stroke-green'}`}
        />
      )}
    </g>
  );

  /** Where the selected part is and how big, in feet. */
  const fields = (id: string, rect: Rect, sized: boolean, min: Size) => (
    <div className="mt-2 flex flex-wrap gap-3">
      <Feet
        label="From the left"
        inches={rect.x}
        min={0}
        onChange={(x) => put(id, { ...rect, x }, 1)}
      />
      <Feet
        label="From the top"
        inches={rect.y}
        min={0}
        onChange={(y) => put(id, { ...rect, y }, 1)}
      />
      {sized && (
        <>
          <Feet
            label="Its width"
            inches={rect.width}
            min={Math.min(min.width, rect.width)}
            onChange={(width) => put(id, { ...rect, width: Math.min(width, size.width) }, 1)}
          />
          <Feet
            label="Its depth"
            inches={rect.depth}
            min={Math.min(min.depth, rect.depth)}
            onChange={(depth) => put(id, { ...rect, depth: Math.min(depth, size.depth) }, 1)}
          />
        </>
      )}
    </div>
  );

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 overflow-x-auto rounded-xl border border-line bg-white p-3">
        <svg
          ref={svg}
          viewBox={viewBox(size)}
          className={SHEET}
          aria-label={`Arrange ${room.name}`}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setSelectedId(undefined);
          }}
        >
          <defs>
            <pattern id="foot" width={12} height={12} patternUnits="userSpaceOnUse">
              <path
                d="M12 0H0V12"
                vectorEffect="non-scaling-stroke"
                className="fill-none stroke-line"
              />
            </pattern>
          </defs>
          <rect width={size.width} height={size.depth} className="fill-white" />
          <rect width={size.width} height={size.depth} fill="url(#foot)" />
          {Object.entries(cuts).map(([id, rect]) =>
            movable(
              id,
              `Not in the room, ${id}`,
              rect,
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.width}
                height={rect.depth}
                className="fill-line"
              />,
            ),
          )}
          {inside.map((place) => {
            const rect = spots[place.id];
            return (
              rect &&
              movable(
                place.id,
                place.name,
                rect,
                <Piece
                  places={places}
                  // What is in a locker is drawn for the size that it has here.
                  place={
                    resized(place, rect)
                      ? { ...place, width: rect.width, depth: rect.depth }
                      : place
                  }
                  rect={rect}
                />,
                clashing.has(place.id) || outside.includes(place),
              )
            );
          })}
          <Walls rect={{ x: 0, y: 0, ...size }} door={door} cutouts={cutouts} named />
          {cut && selectedId && (
            <Corners
              key={selectedId}
              rect={cut}
              room={size}
              min={smallest()}
              onChange={(next) => put(selectedId, next, 1)}
            />
          )}
          {selected && spot && sizable(selected) && (
            <Corners
              key={selected.id}
              rect={spot}
              room={size}
              min={smallest(selected)}
              onChange={(next) => put(selected.id, next, 1)}
            />
          )}
        </svg>
      </div>

      <div className="flex flex-col gap-4">
        <section className="rounded-xl border border-line bg-white p-4" aria-labelledby="room">
          <h2 id="room" className="font-display text-lg font-bold">
            {room.name}
          </h2>
          <p className="text-sm text-muted">Inside measurements, in feet.</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <Feet
              label="Width"
              inches={size.width}
              min={12}
              onChange={(width) => resize({ ...size, width })}
            />
            <Feet
              label="Depth"
              inches={size.depth}
              min={12}
              onChange={(depth) => resize({ ...size, depth })}
            />
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Door
              <select
                value={door ?? ''}
                onChange={(e) => setDoor((e.target.value || null) as MapDoor | null)}
                className={`${input} w-36`}
              >
                <option value="">Not shown</option>
                <option value="top">Top wall</option>
                <option value="right">Right wall</option>
                <option value="bottom">Bottom wall</option>
                <option value="left">Left wall</option>
              </select>
            </label>
          </div>
          <p className="mt-3 text-sm text-muted">
            Not a rectangle? Type its widest and deepest measurements, then cut out each part that
            is not in the room.
          </p>
          <button
            type="button"
            onClick={cutOut}
            disabled={cutouts.length >= 20}
            className={`mt-2 ${button}`}
          >
            Cut out a corner
          </button>
        </section>

        {cut && selectedId ? (
          <section className="rounded-xl border border-line bg-white p-4" aria-labelledby="piece">
            <h2 id="piece" className="font-display text-lg font-bold">
              Not in the room
            </h2>
            <p className="text-sm text-muted">
              The walls go around this part. Drag it to where it is, and drag a corner or type to
              change its size.
            </p>
            {fields(selectedId, cut, true, smallest())}
            <button
              type="button"
              onClick={() => removeCut(selectedId)}
              className={`mt-3 ${button}`}
            >
              Put it back in the room
            </button>
          </section>
        ) : selected && spot ? (
          <section className="rounded-xl border border-line bg-white p-4" aria-labelledby="piece">
            <h2 id="piece" className="font-display text-lg font-bold">
              {selected.name}
            </h2>
            {fields(selected.id, spot, sizable(selected), smallest(selected))}
            {selected.kind === 'locker' ? (
              <p className="mt-3 text-sm text-muted">
                {!sizable(selected)
                  ? 'It has corners cut out, so its size is set on its own map: '
                  : placesIn(places, selected.id).some((p) => p.x !== null)
                    ? `It cannot get smaller than ${feet(smallest(selected))}, or what is in it would not fit. To move that: `
                    : 'Drag a corner to change its size. To arrange what is in it: '}
                <Link href={mapHref(selected.id, true, home)} className="underline">
                  arrange {selected.name}
                </Link>
                . Save this one first.
              </p>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => turn(selected.id, spot)}
                  className={`mt-3 ${button}`}
                >
                  Turn it
                </button>
                {selected.kind === 'shelf' && (
                  <p className="mt-3 text-sm text-muted">
                    Several levels? Save this map, then{' '}
                    <Link href={mapHref(selected.id, true, home)} className="underline">
                      arrange the bins in {selected.name}
                    </Link>
                    .
                  </p>
                )}
              </>
            )}
          </section>
        ) : (
          <p className="text-sm text-muted">
            Drag things to where they really are. Tap one to change its size: drag a corner, or type
            it. The arrow keys move it.
          </p>
        )}

        {missing.length > 0 && (
          <section className="rounded-xl border border-line bg-white p-4" aria-labelledby="missing">
            <h2 id="missing" className="font-display text-lg font-bold">
              Not on the map
            </h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {missing.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={button}
                    onClick={() => {
                      put(p.id, { x: 0, y: 0, ...sizeBefore(p) });
                      setSelectedId(p.id);
                    }}
                  >
                    Add {p.name}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {outside.length > 0 && (
          <p className="text-sm text-danger">
            Going through a wall: {outside.map((p) => p.name).join(', ')}. Move{' '}
            {outside.length === 1 ? 'it' : 'them'} before you save.
          </p>
        )}
        {clashing.size > 0 && (
          <p className="text-sm text-danger">
            On top of each other:{' '}
            {inside
              .filter((p) => clashing.has(p.id))
              .map((p) => p.name)
              .join(', ')}
            .
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white disabled:opacity-60"
          >
            Save map
          </button>
          <Link href={mapHref(room.id, false, home)} className="text-sm underline">
            Cancel
          </Link>
          <FormMessage state={result} />
        </div>
      </div>
    </div>
  );
}
