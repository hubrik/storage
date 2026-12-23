'use client';
import type { ShopResults } from '@storage/api';
import {
  conditionInfo,
  filterCount,
  readShopFilters,
  SHOP_SORTS,
  shopSearchPath,
  SIZE_LABELS,
  type Cents,
  type ShopFilters,
} from '@storage/core';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';

type Choices = Pick<ShopResults, 'categories' | 'conditions' | 'sizes' | 'cities'>;

/**
 * Every filter in one form: beside the things on a wide screen, behind a button on a phone. Nothing
 * changes until "Show results", and the choices end up in the address.
 */
export function Filters({ filters, choices }: { filters: ShopFilters; choices: Choices }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const [busy, start] = useTransition();
  const count = filterCount(filters) + (filters.category ? 1 : 0);
  return (
    <search>
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls="filters"
        onClick={() => setOpen((o) => !o)}
        className="min-h-12 w-full rounded-lg border border-field bg-white px-4 font-semibold lg:hidden"
      >
        {busy ? 'Looking…' : `Filters and sorting${count > 0 ? ` (${count})` : ''}`}
      </button>
      <form
        id="filters"
        action="/search"
        method="get"
        aria-label="Filters"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const params: Record<string, string[]> = {};
          for (const key of new Set(form.keys())) params[key] = form.getAll(key).map(String);
          if (open) {
            // The form is about to be hidden, and the pressed button with it.
            toggle.current?.focus();
            setOpen(false);
          }
          start(() => router.push(shopSearchPath(readShopFilters(params))));
        }}
        className={`${open ? 'block' : 'hidden'} mt-3 rounded-xl border border-line-strong bg-white p-4 lg:mt-0 lg:block`}
      >
        {/* Starts again from the address whenever that changes, such as when a filter is taken off. */}
        <div key={shopSearchPath({ ...filters, page: 1 })} className="space-y-5">
          {filters.q && <input type="hidden" name="q" value={filters.q} />}
          <div>
            <label htmlFor="sort" className="font-semibold">
              Sort by
            </label>
            <select
              id="sort"
              name="sort"
              defaultValue={filters.sort ?? (filters.q ? '' : 'newest')}
              className="mt-1 min-h-11 w-full rounded-lg border bg-white px-3 text-base"
            >
              {filters.q && <option value="">Best match</option>}
              {SHOP_SORTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          {choices.categories.length > 0 && (
            <fieldset>
              <legend className="font-semibold">Category</legend>
              <Choice
                type="radio"
                name="category"
                value=""
                label="All categories"
                on={!filters.category}
              />
              {choices.categories.map((c) => (
                <Choice
                  key={c.slug}
                  type="radio"
                  name="category"
                  value={c.slug}
                  label={c.name}
                  count={c.count}
                  on={filters.category === c.slug}
                />
              ))}
            </fieldset>
          )}
          <fieldset>
            <legend className="font-semibold">Price, in dollars</legend>
            <div className="mt-1 flex gap-3">
              <Dollars name="min" label="From" value={filters.min} />
              <Dollars name="max" label="To" value={filters.max} />
            </div>
          </fieldset>
          {choices.conditions.length > 0 && (
            <fieldset>
              <legend className="font-semibold">Condition</legend>
              {choices.conditions.map((c) => (
                <Choice
                  key={c.key}
                  type="checkbox"
                  name="condition"
                  value={c.key}
                  label={conditionInfo(c.key).label}
                  count={c.count}
                  on={filters.conditions.includes(c.key)}
                />
              ))}
            </fieldset>
          )}
          {choices.sizes.length > 0 && (
            <fieldset>
              <legend className="font-semibold">Size</legend>
              {choices.sizes.map((s) => (
                <Choice
                  key={s.key}
                  type="checkbox"
                  name="size"
                  value={s.key}
                  label={SIZE_LABELS[s.key]}
                  count={s.count}
                  on={filters.sizes.includes(s.key)}
                />
              ))}
            </fieldset>
          )}
          {choices.cities.length > 1 && (
            <fieldset>
              <legend className="font-semibold">Pick up in</legend>
              <Choice type="radio" name="city" value="" label="Any city" on={!filters.city} />
              {choices.cities.map((c) => (
                <Choice
                  key={c.key}
                  type="radio"
                  name="city"
                  value={c.key}
                  label={c.key}
                  count={c.count}
                  on={filters.city === c.key}
                />
              ))}
            </fieldset>
          )}
        </div>
        <button
          type="submit"
          aria-disabled={busy}
          className="mt-5 min-h-12 w-full rounded-lg bg-ink px-4 font-semibold text-white"
        >
          {busy ? 'Looking…' : 'Show results'}
        </button>
      </form>
    </search>
  );
}

function Choice({
  type,
  name,
  value,
  label,
  count,
  on,
}: {
  type: 'radio' | 'checkbox';
  name: string;
  value: string;
  label: string;
  count?: number;
  on: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type={type}
        name={name}
        value={value}
        defaultChecked={on}
        className="size-5 shrink-0 accent-ink"
      />
      <span className="flex-1 leading-snug">{label}</span>
      {count != null && <span className="text-sm text-muted">{count}</span>}
    </label>
  );
}

function Dollars({ name, label, value }: { name: string; label: string; value?: Cents }) {
  return (
    <label className="flex-1 text-sm">
      {label}
      <input
        type="text"
        name={name}
        inputMode="decimal"
        autoComplete="off"
        pattern="\s*\$?\s*\d+(\.\d{1,2})?\s*"
        title="An amount such as 50 or 49.50"
        defaultValue={value == null ? '' : value / 100}
        className="mt-1 min-h-11 w-full rounded-lg border bg-white px-3 text-base"
      />
    </label>
  );
}
