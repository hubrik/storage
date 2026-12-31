'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import type { ShelfPlan, SiteMapPlace } from '@storage/api';
import { SHELF_MAX, shelfGrid, type ShelfPlace } from '@storage/core';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { mapHref, type MapHome } from '@/lib/site-map';
import { binStyle, ShelfFront } from './shelf-front';

const input = 'min-h-10 w-24 rounded-lg border border-line-strong bg-white px-2 text-sm';

function Count({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className={input}>
        {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    </label>
  );
}

/** Say how many levels a shelf has, and put its bins where they are. */
export function ShelfEditor({
  shelf,
  bins,
  oneOnRight,
  action,
  home,
}: {
  shelf: SiteMapPlace;
  bins: SiteMapPlace[];
  /** From `slotOneOnRight`. */
  oneOnRight: boolean;
  /** Saves it, and goes back to the map. */
  action: (plan: ShelfPlan) => Promise<ActionResult>;
  home?: MapHome;
}) {
  const [grid, setGrid] = useState(() =>
    shelfGrid({ levels: shelf.levels ?? 1, slots: shelf.slots ?? Math.max(bins.length, 1) }, bins),
  );
  const [heldId, setHeldId] = useState<string>();
  const [result, setResult] = useState<ActionResult>(null);
  const [saving, startSaving] = useTransition();
  const held = bins.find((b) => b.id === heldId);
  // Customers call it a locker. In the back office that is a room with shelves.
  const word = home === 'own' ? 'locker' : 'shelf';

  const resize = (levels: number, slots: number) =>
    setGrid(
      shelfGrid(
        { levels, slots },
        bins.map(({ id }) => ({
          id,
          level: grid.places[id]?.level ?? null,
          slot: grid.places[id]?.slot ?? null,
        })),
      ),
    );
  // Until someone has arranged this shelf, a new number of levels stacks the bins afresh.
  const [arranged, setArranged] = useState(shelf.levels !== null);
  const setLevels = (levels: number) => {
    if (arranged) resize(levels, grid.slots);
    else
      setGrid(
        shelfGrid(
          { levels, slots: Math.ceil(Math.max(bins.length, 1) / levels) },
          bins.map(({ id }) => ({ id, level: null, slot: null })),
        ),
      );
  };

  /** Put a bin somewhere. One that is there already goes where the first came from. */
  const move = (id: string, to: ShelfPlace) => {
    const from = grid.places[id];
    if (!from) return;
    const there = Object.entries(grid.places).find(
      ([, p]) => p.level === to.level && p.slot === to.slot,
    )?.[0];
    setGrid({
      ...grid,
      places: { ...grid.places, ...(there ? { [there]: from } : {}), [id]: to },
    });
    setArranged(true);
    setHeldId(undefined);
  };

  const save = () =>
    startSaving(async () => {
      setResult(
        await action({
          shelfId: shelf.id,
          levels: grid.levels,
          slots: grid.slots,
          bins: Object.entries(grid.places).map(([id, at]) => ({ id, ...at })),
        }),
      );
    });

  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="flex flex-wrap gap-4 rounded-xl border border-line bg-white p-4">
        <Count
          label="Levels"
          value={grid.levels}
          min={1}
          max={SHELF_MAX.levels}
          onChange={setLevels}
        />
        <Count
          label="Bins side by side"
          value={grid.slots}
          min={Math.max(1, Math.ceil(bins.length / grid.levels))}
          max={SHELF_MAX.slots}
          onChange={(slots) => resize(grid.levels, slots)}
        />
      </div>
      <p role="status" className="text-sm text-muted">
        {held
          ? `Now click where ${held.name} goes. If a bin is there, they trade places.`
          : `This is the ${word} as you see it from the middle of the room. Drag a bin to where it really is, or click the bin and then the place.`}
      </p>
      <div className="rounded-xl border border-line bg-white p-4">
        <ShelfFront
          name={shelf.name}
          grid={grid}
          bins={bins}
          oneOnRight={oneOnRight}
          cell={(bin, at, fromLeft) => (
            <button
              type="button"
              draggable={Boolean(bin)}
              aria-pressed={bin ? bin.id === heldId : undefined}
              aria-label={`${bin?.name ?? 'Empty place'}, level ${at.level}, place ${fromLeft}`}
              onClick={() => {
                if (heldId && heldId !== bin?.id) move(heldId, at);
                else setHeldId(heldId ? undefined : bin?.id);
              }}
              onDragStart={(e) => {
                if (!bin) return;
                e.dataTransfer.setData('text/plain', bin.id);
                e.dataTransfer.effectAllowed = 'move';
                setHeldId(bin.id);
              }}
              onDragEnd={() => setHeldId(undefined)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain');
                if (id !== bin?.id) move(id, at);
              }}
              className={
                bin
                  ? `${binStyle(bin, bin.id === heldId)} cursor-move`
                  : `h-full min-h-11 w-full rounded-md ${heldId ? 'bg-green-tint' : 'bg-paper'}`
              }
            >
              {bin?.name}
            </button>
          )}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white disabled:opacity-60"
        >
          Save {word}
        </button>
        <Link href={mapHref(shelf.id, false, home)} className="text-sm underline">
          Cancel
        </Link>
        <FormMessage state={result} />
      </div>
    </div>
  );
}
