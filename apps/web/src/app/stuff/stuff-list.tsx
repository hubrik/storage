'use client';
import {
  shelveStuff,
  photoUrls,
  STUFF_GROUPS,
  stuffChoices,
  stuffSummary,
  toggleStuff,
  type Category,
  type StuffChoice,
  type StuffPart,
} from '@storage/api';
import {
  ALL_STUFF,
  countStuff,
  filterStuff,
  findThings,
  formatCents,
  searchable,
  sortStuff,
  STUFF_SORTS,
  stuffFilterCount,
  tagText,
  totalWorth,
  type CustomerGroup,
  type SameWord,
  type StuffFacts,
} from '@storage/core';
import { statusColors } from '@/lib/status-colors';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { control, plain } from '@/components/action-form';
import { PhotoButton } from '@/components/photo-button';
import { readStuffView, stuffAddress, type StuffView } from '@/lib/stuff-address';
import { createClient } from '@/lib/supabase/client';
import { ThingPhoto } from './thing-photo';

export type ListedThing = StuffFacts & {
  title: string;
  group: CustomerGroup;
  label: string;
  meta: string;
  /** "Belongs to Sam Helper", when it is not of whoever the list is about. */
  mark?: string;
  photo?: string;
  /** Where all its photos are, the main one first. */
  photos: string[];
  /** What it can be found by. */
  words: (string | null | undefined)[];
};

type Choices = { part: StuffPart; title: string; choices: StuffChoice[] }[];

const PAUSE_MS = 300;
const VIEWS = [
  { key: 'photos', label: 'Photos' },
  { key: 'list', label: 'List' },
] as const;

/** Searching, filters and sorting work on what is already here, so results show with every letter. */
export function StuffList({
  things: listed,
  categories,
  sameWords,
  owners,
  of,
  theirs = false,
}: {
  things: ListedThing[];
  categories: Category[];
  sameWords: SameWord[];
  /** Whose things there are, when they are not all of one. */
  owners: StuffChoice[];
  /** Whose things they are, for the address. */
  of?: string;
  /** Not only their own. */
  theirs?: boolean;
}) {
  const params = useSearchParams();
  const [state, setState] = useState(() => readStuffView(params));
  const [seen, setSeen] = useState(params);
  // "My stuff" in the menu starts again with everything.
  if (params !== seen) {
    setSeen(params);
    if (stuffAddress(readStuffView(params)) === '/stuff') setState(readStuffView(params));
  }
  const { q, filters, sort, view } = state;
  const change = (part: Partial<StuffView>) => setState((s) => ({ ...s, ...part }));

  const address = stuffAddress(state, of);
  useEffect(() => {
    // Not with every letter: browsers limit how often an address may change.
    const write = () => {
      if (address !== `${location.pathname}${location.search}`)
        window.history.replaceState(null, '', address);
    };
    const t = setTimeout(write, PAUSE_MS);
    // A link tapped within the pause: written after that, the address would cancel the page change.
    const now = (e: MouseEvent) => {
      if (!(e.target instanceof Element && e.target.closest('a'))) return;
      clearTimeout(t);
      write();
    };
    document.addEventListener('click', now, { capture: true });
    return () => {
      clearTimeout(t);
      document.removeEventListener('click', now, { capture: true });
    };
  }, [address]);

  const things = useMemo(() => listed.map((t) => ({ ...t, find: searchable(t.words) })), [listed]);
  const search = useMemo(() => findThings(q, things, sameWords), [q, things, sameWords]);
  const counts = useMemo(() => countStuff(search.found, filters), [search, filters]);
  const visible = useMemo(
    () => sortStuff(filterStuff(search.found, filters), sort),
    [search, filters, sort],
  );
  // Under headings when they are by category, or else in one go.
  const shelves = useMemo(
    () =>
      sort === 'category'
        ? shelveStuff(visible, categories)
        : [{ key: '', count: visible.length, things: visible }],
    [visible, sort, categories],
  );
  // Of those whose things are picked, so that what a team owns can be told from what is in its spaces.
  const worth = useMemo(
    () => totalWorth(filterStuff(listed, { ...ALL_STUFF, owners: filters.owners })),
    [listed, filters.owners],
  );
  const filterCount = stuffFilterCount(filters);
  const narrowed = !!q.trim() || filterCount > 0 || filters.group !== 'all';

  return (
    <>
      <p className="mt-1 text-muted">{stuffSummary(listed)}</p>
      {worth.priced > 0 && (
        <p className="mt-4 rounded-xl border border-line bg-white p-4">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-semibold">Estimated value</span>
            <span className="font-display text-2xl font-bold">{formatCents(worth.cents)}</span>
          </span>
          <span className="block text-sm text-muted">
            What {theirs ? 'these' : 'your'} things might sell for second-hand.
            {worth.waiting > 0 &&
              ` ${worth.waiting} ${worth.waiting === 1 ? 'thing has' : 'things have'} no price yet.`}
          </span>
        </p>
      )}

      <search className="mt-6 flex flex-wrap items-end gap-3">
        <label className="flex min-w-60 flex-1 flex-col gap-1 text-sm font-semibold">
          {theirs ? 'Search these things' : 'Search my stuff'}
          <input
            type="search"
            value={q}
            maxLength={100}
            onChange={(e) => change({ q: e.target.value })}
            autoComplete="off"
            placeholder="Name, brand or bin"
            className={`${control} text-base`}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Sort by
          <select
            value={sort}
            onChange={(e) =>
              change({ sort: STUFF_SORTS.find((s) => s.key === e.target.value)?.key ?? sort })
            }
            className={`${control} text-base`}
          >
            {STUFF_SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <div role="group" aria-label="View" className="flex rounded-xl bg-line p-1">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              aria-pressed={view === v.key}
              onClick={() => change({ view: v.key })}
              className={`min-h-11 rounded-lg px-4 text-sm font-semibold ${view === v.key ? 'bg-white' : ''}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </search>

      <div role="group" aria-label="Show" className="mt-4 flex flex-wrap gap-2">
        {STUFF_GROUPS.map((g) => {
          const on = filters.group === g.key;
          const n = (g.key === 'all' ? counts.all : counts.group[g.key]) ?? 0;
          // Most of the time nothing is on its way.
          if (g.key === 'other' && n === 0 && !on) return null;
          return (
            <button
              key={g.key}
              type="button"
              aria-pressed={on}
              onClick={() => change({ filters: { ...filters, group: g.key } })}
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${on ? 'border-ink bg-ink text-white' : 'border-field bg-white'}`}
            >
              {g.label} · {n}
            </button>
          );
        })}
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[15rem_1fr]">
        <Filters
          choices={stuffChoices(categories, filters, owners)}
          counts={counts}
          on={filters}
          count={filterCount}
          onToggle={(part, key) => change({ filters: toggleStuff(filters, part, key, categories) })}
          onClear={() => change({ filters: { ...ALL_STUFF, group: filters.group } })}
        />
        <section aria-label="Things">
          <p role="status" className="mb-3 text-sm text-muted empty:mb-0">
            {narrowed &&
              visible.length > 0 &&
              `${search.close ? 'No exact match. Close: ' : ''}${visible.length} of ${listed.length} things`}
          </p>
          {visible.length === 0 ? (
            <div className="rounded-xl border border-line bg-white p-8 text-center">
              <p className="mb-4">
                {q.trim() ? `Nothing here matches “${q.trim()}”` : 'Nothing fits all of that'}
                {q.trim() && (filterCount > 0 || filters.group !== 'all')
                  ? ' with these filters.'
                  : '.'}
              </p>
              <button
                type="button"
                onClick={() => change({ q: '', filters: ALL_STUFF })}
                className={plain}
              >
                Show everything
              </button>
            </div>
          ) : (
            shelves.map((s) => (
              <Fragment key={s.key}>
                {s.category && (
                  <h2 className="mt-8 mb-3 font-display text-xl font-bold first:mt-0">
                    {s.category}{' '}
                    <span className="font-sans text-sm font-normal text-muted">{s.count}</span>
                  </h2>
                )}
                {s.kind && (
                  <h3 className="mt-5 mb-2 font-semibold">
                    {s.kind}{' '}
                    <span className="text-sm font-normal text-muted">{s.things.length}</span>
                  </h3>
                )}
                <ul
                  className={
                    view === 'list'
                      ? 'flex flex-col gap-2'
                      : 'grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4'
                  }
                >
                  {s.things.map((t) => (
                    <li key={t.id}>
                      <Thing thing={t} list={view === 'list'} />
                    </li>
                  ))}
                </ul>
              </Fragment>
            ))
          )}
        </section>
      </div>
    </>
  );
}

/** The links to private photos work for an hour, so they are made when someone looks. */
async function linksFor(photos: ListedThing['photos'], shown?: string) {
  const urls = await photoUrls(createClient(), photos);
  const found = photos.flatMap((p, i) =>
    urls[p] ? [{ src: urls[p], small: i === 0 ? shown : undefined }] : [],
  );
  if (found.length === 0) throw new Error('No links');
  return found;
}

const Tags = ({ of: { tags = [] } }: { of: ListedThing }) =>
  tags.length > 0 && <span className="block text-sm font-semibold">{tagText(tags)}</span>;

/** Tapping it anywhere opens the thing's own page, but for the button on its photo. */
function Thing({ thing: t, list }: { thing: ListedThing; list: boolean }) {
  const { fg } = statusColors[t.group];
  const frame = 'rounded-2xl border border-line bg-white hover:border-ink';
  const href = `/stuff/${t.id}`;
  // Its photo is too small here for a button of its own.
  if (list)
    return (
      <Link
        href={href}
        prefetch={false}
        className={`flex min-h-16 items-center gap-3 p-2 pr-4 ${frame}`}
      >
        <ThingPhoto url={t.photo} group={t.group} className="size-16 rounded-lg" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{t.title}</span>
          <span className="block text-sm text-muted">{t.meta}</span>
          {t.mark && <span className="block text-sm text-muted">{t.mark}</span>}
          <Tags of={t} />
        </span>
        <span className="text-right text-sm">
          <span className="block font-semibold" style={{ color: fg }}>
            {t.label}
          </span>
          {/* The price of a thing for sale or sold is under its name. */}
          {t.group !== 'for_sale' && t.group !== 'sold' && !!t.worth && (
            <span className="block text-muted">about {formatCents(t.worth)}</span>
          )}
        </span>
      </Link>
    );
  return (
    <div className={`relative h-full ${frame}`}>
      <Link href={href} prefetch={false} className="block h-full overflow-hidden rounded-2xl">
        <ThingPhoto url={t.photo} group={t.group} className="aspect-[4/3] w-full" />
        <span
          className="absolute top-2 left-2 rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold"
          style={{ color: fg }}
        >
          {t.label}
        </span>
        <span className="block p-3">
          <span className="line-clamp-2 leading-snug font-semibold">{t.title}</span>
          <span className="mt-1 block text-sm text-muted">{t.meta}</span>
          {t.mark && <span className="block text-sm text-muted">{t.mark}</span>}
          <Tags of={t} />
        </span>
      </Link>
      {t.photo && (
        // Over the photo, letting taps beside the button through to the link.
        <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[4/3] *:pointer-events-auto">
          <PhotoButton
            title={t.title}
            href={href}
            photos={t.photos.map((_, i) => ({ small: i === 0 ? t.photo : undefined }))}
            load={() => linksFor(t.photos, t.photo)}
          />
        </div>
      )}
    </div>
  );
}

/** Beside the things on a wide screen, behind a button on a phone. */
function Filters({
  choices,
  counts,
  on,
  count,
  onToggle,
  onClear,
}: {
  choices: Choices;
  counts: ReturnType<typeof countStuff>;
  on: StuffView['filters'];
  count: number;
  onToggle: (part: StuffPart, key: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="filters"
        onClick={() => setOpen((o) => !o)}
        className={`w-full lg:hidden ${plain}`}
      >
        Filters{count > 0 && ` (${count})`}
      </button>
      <div
        id="filters"
        role="group"
        aria-label="Filters"
        className={`${open ? 'flex' : 'hidden'} mt-3 flex-col gap-5 rounded-xl border border-line bg-white p-4 lg:mt-0 lg:flex`}
      >
        {choices.map(({ part, title, choices: all }) => {
          const picked: string[] = on[part];
          // A choice nobody can use is left out, unless it is on.
          const shown = all.filter((c) => counts[part][c.key] || picked.includes(c.key));
          if (shown.length === 0) return null;
          return (
            <fieldset key={part}>
              <legend className="font-semibold">{title}</legend>
              {shown.map((c) => (
                <label key={c.key} className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={picked.includes(c.key)}
                    onChange={() => onToggle(part, c.key)}
                    className="size-5 shrink-0 accent-ink"
                  />
                  <span className="flex-1 leading-snug">{c.label}</span>
                  <span className="text-sm text-muted">{counts[part][c.key] ?? 0}</span>
                </label>
              ))}
            </fieldset>
          );
        })}
        {count > 0 && (
          <button type="button" onClick={onClear} className={plain}>
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}
