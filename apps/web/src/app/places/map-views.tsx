'use client';
// The map in 3D or from above.
import { useState } from 'react';

const VIEWS = [
  { key: 'solid', label: '3D' },
  { key: 'flat', label: 'From above' },
] as const;

export function MapViews(maps: Record<(typeof VIEWS)[number]['key'], React.ReactNode>) {
  const [view, setView] = useState<keyof typeof maps>('solid');
  return (
    <>
      <fieldset className="inline-flex overflow-hidden rounded-xl border border-field bg-white">
        <legend className="sr-only">How to see the map</legend>
        {VIEWS.map(({ key, label }) => (
          <label
            key={key}
            className="relative flex min-h-11 cursor-pointer items-center px-5 font-semibold has-checked:bg-ink has-checked:text-white has-focus-visible:outline-2 has-focus-visible:-outline-offset-4"
          >
            <input
              type="radio"
              name="map-view"
              checked={view === key}
              onChange={() => setView(key)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
            {label}
          </label>
        ))}
      </fieldset>
      {maps[view]}
    </>
  );
}
