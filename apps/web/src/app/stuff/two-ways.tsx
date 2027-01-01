'use client';

import { Fragment, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

const WAYS = [
  { id: 'app', label: 'Get the App' },
  { id: 'pickup', label: 'Book a pickup' },
] as const;
type Way = (typeof WAYS)[number]['id'];

const icons: Record<Way, ReactNode> = {
  app: (
    <>
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M10.5 18.5h3" />
    </>
  ),
  pickup: (
    <>
      <path d="M2.5 17V6.5h11V17M13.5 10h4l4 4v3h-2M9.5 17h5M2.5 17h2" />
      <circle cx="7" cy="17.5" r="2" />
      <circle cx="17" cy="17.5" r="2" />
    </>
  ),
};

/** The app or a pickup, as two tabs of equal weight. Only the app when a pickup is not open to them. */
export function TwoWays(panels: Record<Way, ReactNode>) {
  const [open, setOpen] = useState<Way>('app');
  const tabs = useRef<Partial<Record<Way, HTMLButtonElement | null>>>({});

  /** The arrow keys go between the tabs, and Tab goes on to what is in the open one. */
  function onKeyDown(e: KeyboardEvent) {
    const to =
      e.key === 'Home'
        ? 'app'
        : e.key === 'End'
          ? 'pickup'
          : e.key === 'ArrowLeft' || e.key === 'ArrowRight'
            ? open === 'app'
              ? 'pickup'
              : 'app'
            : undefined;
    if (!to) return;
    e.preventDefault();
    setOpen(to);
    tabs.current[to]?.focus();
  }

  const card = 'mt-4 overflow-hidden rounded-xl border border-line bg-white';
  if (!panels.pickup) return <div className={card}>{panels.app}</div>;
  return (
    <>
      <div
        role="tablist"
        aria-labelledby="start"
        onKeyDown={onKeyDown}
        className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4"
      >
        {WAYS.map(({ id, label }, i) => (
          <Fragment key={id}>
            {i > 0 && (
              <span aria-hidden="true" className="text-lg text-muted">
                or
              </span>
            )}
            <button
              ref={(tab) => {
                tabs.current[id] = tab;
              }}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={open === id}
              aria-controls={`way-${id}`}
              tabIndex={open === id ? 0 : -1}
              onClick={() => setOpen(id)}
              className={`flex min-h-16 flex-col items-center justify-center gap-x-3 gap-y-1 rounded-xl border-2 px-2 py-3 font-display text-lg font-bold sm:flex-row sm:text-xl ${open === id ? 'border-ink bg-ink text-white' : 'border-field bg-white hover:border-ink'}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-7 shrink-0"
              >
                {icons[id]}
              </svg>
              {label}
            </button>
          </Fragment>
        ))}
      </div>
      {WAYS.map(({ id }) => (
        <div
          key={id}
          role="tabpanel"
          id={`way-${id}`}
          aria-labelledby={`tab-${id}`}
          hidden={open !== id}
          className={card}
        >
          {panels[id]}
        </div>
      ))}
    </>
  );
}
