'use client';
import Link from 'next/link';
import { useRef, useState, useTransition } from 'react';
import type { SiteMapPlace } from '@storage/api';
import {
  DEFAULT_SIZE,
  feetToInches,
  inchesToFeet,
  MAP_MAX,
  MAP_STEP,
  moveInside,
  overlaps,
  type MapDoor,
  type Rect,
  type Size,
} from '@storage/core';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { mapHref, onPlan, roomLayout } from '@/lib/site-map';
import { savePlan } from './actions';
import { Piece, SHEET, viewBox, Walls } from './drawing';

const input = 'min-h-10 w-24 rounded-lg border border-line-strong bg-white px-2 text-sm';
const button = 'min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold';
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-MAP_STEP, 0],
  ArrowRight: [MAP_STEP, 0],
  ArrowUp: [0, -MAP_STEP],
  ArrowDown: [0, MAP_STEP],
};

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

export function MapEditor({ places, room }: { places: SiteMapPlace[]; room: SiteMapPlace }) {
  const [start] = useState(() => roomLayout(places, room));
  const [size, setSize] = useState<Size>(start.room);
  const [door, setDoor] = useState<MapDoor | null>(room.door);
  const [spots, setSpots] = useState<Record<string, Rect>>(() =>
    Object.fromEntries(
      start.placed.map(({ place, x, y, width, depth }) => [place.id, { x, y, width, depth }]),
    ),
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
  const clashing = new Set(
    inside.flatMap((a) =>
      inside
        .filter((b) => a.id !== b.id && spots[a.id] && spots[b.id])
        .filter((b) => overlaps(spots[a.id]!, spots[b.id]!))
        .map((b) => b.id),
    ),
  );

  /** Dragging snaps to half feet. A typed number is used as it is, to the inch. */
  const put = (id: string, rect: Rect, step?: number) =>
    setSpots((now) => ({ ...now, [id]: moveInside(rect, size, step) }));
  const resize = (next: Size) => {
    setSize(next);
    setSpots((now) =>
      Object.fromEntries(Object.entries(now).map(([id, r]) => [id, moveInside(r, next, 1)])),
    );
  };
  const turn = (id: string, r: Rect) => put(id, { ...r, width: r.depth, depth: r.width }, 1);

  /** Where the pointer is, in inches on the plan. */
  const at = (e: React.PointerEvent) => {
    const matrix = svg.current?.getScreenCTM();
    return matrix ? new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()) : null;
  };

  const save = () =>
    startSaving(async () => {
      setResult(
        await savePlan({
          roomId: room.id,
          ...size,
          door,
          places: Object.entries(spots).map(([id, r]) => ({ id, ...r })),
        }),
      );
    });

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
          {inside.map((place) => {
            const rect = spots[place.id];
            if (!rect) return null;
            const isSelected = place.id === selectedId;
            return (
              <g
                key={place.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`${place.name}, ${inchesToFeet(rect.x)} feet from the left, ${inchesToFeet(rect.y)} feet from the top`}
                className="cursor-move touch-none"
                // The frame drawn around the selected place shows the focus.
                style={{ outline: 'none' }}
                onFocus={() => setSelectedId(place.id)}
                onPointerDown={(e) => {
                  const p = at(e);
                  if (!p) return;
                  setSelectedId(place.id);
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = { id: place.id, dx: p.x - rect.x, dy: p.y - rect.y };
                }}
                onPointerMove={(e) => {
                  const p = at(e);
                  const d = drag.current;
                  if (p && d?.id === place.id)
                    put(place.id, { ...rect, x: p.x - d.dx, y: p.y - d.dy });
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
                  put(place.id, { ...rect, x: rect.x + step[0], y: rect.y + step[1] });
                }}
              >
                <Piece places={places} place={place} rect={rect} />
                {(isSelected || clashing.has(place.id)) && (
                  <rect
                    x={rect.x}
                    y={rect.y}
                    width={rect.width}
                    height={rect.depth}
                    strokeWidth={4}
                    vectorEffect="non-scaling-stroke"
                    className={`fill-transparent ${clashing.has(place.id) ? 'stroke-danger' : 'stroke-green'}`}
                  />
                )}
              </g>
            );
          })}
          <Walls rect={{ x: 0, y: 0, ...size }} door={door} named />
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
        </section>

        {selected && spot ? (
          <section className="rounded-xl border border-line bg-white p-4" aria-labelledby="piece">
            <h2 id="piece" className="font-display text-lg font-bold">
              {selected.name}
            </h2>
            <div className="mt-2 flex flex-wrap gap-3">
              <Feet
                label="From the left"
                inches={spot.x}
                min={0}
                onChange={(x) => put(selected.id, { ...spot, x }, 1)}
              />
              <Feet
                label="From the top"
                inches={spot.y}
                min={0}
                onChange={(y) => put(selected.id, { ...spot, y }, 1)}
              />
              {selected.kind !== 'locker' && (
                <>
                  <Feet
                    label="Its width"
                    inches={spot.width}
                    min={MAP_STEP}
                    onChange={(width) => put(selected.id, { ...spot, width }, 1)}
                  />
                  <Feet
                    label="Its depth"
                    inches={spot.depth}
                    min={MAP_STEP}
                    onChange={(depth) => put(selected.id, { ...spot, depth }, 1)}
                  />
                </>
              )}
            </div>
            {selected.kind === 'locker' ? (
              <p className="mt-3 text-sm text-muted">
                Its size is set on its own map:{' '}
                <Link href={mapHref(selected.id, true)} className="underline">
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
                    <Link href={mapHref(selected.id, true)} className="underline">
                      arrange the bins on {selected.name}
                    </Link>
                    .
                  </p>
                )}
              </>
            )}
          </section>
        ) : (
          <p className="text-sm text-muted">
            Drag things to where they really are. Tap one to type its size, or move it with the
            arrow keys.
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
                      const own = p.kind === 'locker' ? roomLayout(places, p).room : null;
                      const known =
                        p.width !== null && p.depth !== null
                          ? { width: p.width, depth: p.depth }
                          : (own ?? DEFAULT_SIZE[p.kind]);
                      put(p.id, { x: 0, y: 0, ...known });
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
          <Link href={mapHref(room.id)} className="text-sm underline">
            Cancel
          </Link>
          <FormMessage state={result} />
        </div>
      </div>
    </div>
  );
}
