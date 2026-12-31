'use client';
import { findPlaces, type PlaceRow } from '@storage/core';
import { useEffect, useId, useRef, useState } from 'react';
import { control } from './action-form';

const GAP = 6;
const TALLEST = 420;
/** Wider than a narrow button, for names that are deep in the list. */
const WIDE = 360;
const EDGE = 16;

/**
 * Picks one place from a list with each under what it is in, and a box to search it. The browser
 * closes it on Escape and on a tap elsewhere. It is placed here, as not every browser can do that in CSS.
 */
export function PlacePicker({
  label,
  placeholder = 'Choose',
  name,
  places,
  value,
  onChange,
}: {
  label: string;
  /** On the button until one is picked. */
  placeholder?: string;
  /** To send it with a form. */
  name?: string;
  places: PlaceRow[];
  /** '' until one is picked. */
  value: string;
  onChange: (id: string) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const above = useRef(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [moved, setMoved] = useState<string>();

  const { rows, found } = findPlaces(query, places);
  const picked = places.find((p) => p.id === value);
  const can = rows.filter((r) => r.allowed);
  const active =
    can.find((r) => r.id === moved) ?? found.find((r) => r.id === value) ?? found[0] ?? null;
  const optionId = (row: PlaceRow) => `${id}-${row.id}`;
  const activeId = active ? optionId(active) : undefined;

  /** Under the button, or above it when there is more room there. The side stays while it is open. */
  function put(first: boolean) {
    if (!trigger.current || !panel.current) return;
    const at = trigger.current.getBoundingClientRect();
    const style = panel.current.style;
    if (first) {
      const under = (window.visualViewport?.height ?? window.innerHeight) - at.bottom;
      above.current = under < TALLEST && at.top > under;
      const room = (above.current ? at.top : under) - 2 * GAP;
      style.maxHeight = `${Math.max(220, Math.min(TALLEST, room))}px`;
    }
    const top = above.current ? at.top - GAP : at.bottom + GAP;
    style.top = `${top + window.scrollY}px`;
    const page = document.documentElement.clientWidth;
    const width = Math.max(at.width, Math.min(WIDE, page - 2 * EDGE));
    const left = Math.max(EDGE, Math.min(at.left, page - EDGE - width));
    style.left = `${left + window.scrollX}px`;
    style.width = `${width}px`;
    style.transform = above.current ? 'translateY(-100%)' : '';
  }

  useEffect(() => {
    if (!open) return;
    const follow = () => put(false);
    window.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow);
      window.removeEventListener('resize', follow);
    };
  }, [open]);

  useEffect(() => {
    if (open && activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeId]);

  function pick(row: PlaceRow) {
    if (!row.allowed) return;
    onChange(row.id);
    panel.current?.hidePopover();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    // Not while a letter is still being put together, as in Japanese.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      // Never sends the form it is in.
      e.preventDefault();
      if (active) pick(active);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = can[can.findIndex((r) => r === active) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) setMoved(next.id);
    }
  }

  return (
    <div className="flex flex-col gap-1 text-sm font-semibold">
      <span id={`${id}-label`}>{label}</span>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={trigger}
        type="button"
        popoverTarget={`${id}-panel`}
        aria-haspopup="dialog"
        aria-labelledby={`${id}-label ${id}-value`}
        className={`${control} flex w-full items-center justify-between gap-2 border-field py-2 text-left`}
      >
        <span id={`${id}-value`} className="min-w-0 break-words">
          {picked?.line ?? placeholder}
        </span>
        <span aria-hidden className="text-muted">
          ▾
        </span>
      </button>
      <div
        ref={panel}
        id={`${id}-panel`}
        popover="auto"
        role="dialog"
        aria-label="Places"
        onBeforeToggle={(e) => {
          if (e.newState !== 'open') return;
          setQuery('');
          setMoved(undefined);
          put(true);
        }}
        onToggle={(e) => setOpen(e.newState === 'open')}
        className="absolute inset-auto m-0 flex-col rounded-xl border border-line-strong bg-white text-base font-normal text-ink shadow-lg open:flex"
      >
        <div className="border-b border-line p-2">
          <input
            // React's autoFocus is for when it is first on the page, this for when the list opens.
            ref={(el) => el?.setAttribute('autofocus', '')}
            type="search"
            role="combobox"
            aria-label="Find a place"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder="Find a place"
            autoComplete="off"
            enterKeyHint="done"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setMoved(undefined);
            }}
            onKeyDown={onKeyDown}
            className={`${control} w-full`}
          />
        </div>
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Places"
          className="min-h-0 overflow-y-auto overscroll-contain p-2"
        >
          {rows.map((row) => (
            <li
              key={row.id}
              id={optionId(row)}
              role="option"
              aria-label={row.note ? `${row.line} (${row.note})` : row.line}
              aria-selected={row.id === value}
              aria-disabled={!row.allowed}
              data-active={row === active || undefined}
              // The focus stays in the search box.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(row)}
              style={{ paddingLeft: `${0.75 + row.depth * 1.25}rem` }}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-lg py-1.5 pr-3 ${
                row.allowed
                  ? 'cursor-pointer hover:bg-paper data-active:bg-green-tint'
                  : 'text-sm text-muted'
              } ${row.depth === 0 ? 'font-semibold' : ''}`}
            >
              <span className="min-w-0 break-words">
                {row.name}
                {row.whose && <span className="font-normal text-muted"> ({row.whose})</span>}
                {row.note && <span className="font-normal text-muted"> ({row.note})</span>}
              </span>
              {row.id === value && <span aria-hidden>✓</span>}
            </li>
          ))}
        </ul>
        {rows.length === 0 && <p className="px-4 pb-4 text-muted">No place found.</p>}
      </div>
    </div>
  );
}
