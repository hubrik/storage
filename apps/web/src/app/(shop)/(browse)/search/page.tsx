import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { listCategories, searchShop, type ShopResults } from '@storage/api';
import {
  conditionInfo,
  filterCount,
  priceRangeText,
  readShopFilters,
  shopSearchPath,
  SIZE_LABELS,
  type ShopFilters,
} from '@storage/core';
import { env } from '@/lib/env';
import { publicClient } from '@/lib/supabase/public';
import { GridPlaceholder, ItemGrid } from '../item-grid';
import { Filters } from './filters';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The category's name, or undefined for one that does not exist. */
async function categoryName(slug?: string) {
  if (!slug) return undefined;
  return (await listCategories(publicClient())).find((c) => c.slug === slug)?.name;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const filters = readShopFilters(await searchParams);
  const name = await categoryName(filters.category);
  // Search engines get each category once, not every mix of words and filters.
  const plain =
    !filters.q &&
    !filters.sort &&
    filters.page === 1 &&
    filterCount(filters) === 0 &&
    (!filters.category || name);
  return {
    title: filters.q ? `“${filters.q}”` : (name ?? 'Everything for sale'),
    description: `${name ?? 'Gear, furniture and more'} from local households, ready to pick up.`,
    ...(plain
      ? {
          alternates: {
            canonical: `${env.NEXT_PUBLIC_SITE_URL}${shopSearchPath({ category: filters.category })}`,
          },
        }
      : { robots: { index: false } }),
  };
}

export default async function Search({ searchParams }: Props) {
  const filters = readShopFilters(await searchParams);
  // Always fresh: a sold thing must disappear at once.
  await connection();
  const results = searchShop(publicClient(), filters);
  const name = await categoryName(filters.category);
  return (
    <main className="mx-auto max-w-5xl px-5 py-6 sm:py-10">
      <h1 className="font-display text-3xl font-bold [overflow-wrap:anywhere] sm:text-4xl">
        {filters.q ? `Results for “${filters.q}”` : (name ?? 'Everything for sale')}
      </h1>
      <div className="mt-5 items-start gap-8 lg:grid lg:grid-cols-[15rem_1fr]">
        <Suspense fallback={<div aria-hidden className="h-12 rounded-lg bg-line lg:h-96" />}>
          <FiltersFor filters={filters} results={results} />
        </Suspense>
        <div className="mt-5 lg:mt-0">
          <Suspense key={shopSearchPath(filters)} fallback={<GridPlaceholder />}>
            <Results filters={filters} results={results} category={name} />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

type Found = { filters: ShopFilters; results: Promise<ShopResults> };

async function FiltersFor({ filters, results }: Found) {
  const { categories, conditions, sizes, cities } = await results;
  return <Filters filters={filters} choices={{ categories, conditions, sizes, cities }} />;
}

async function Results({ filters, results, category }: Found & { category?: string }) {
  const found = await results;
  const chips = chosen(filters, category);
  const several = found.cities.length > 1;
  const pages = Math.ceil(found.total / found.page_size);
  const count = found.total === 1 ? '1 thing' : `${found.total.toLocaleString('en-CA')} things`;
  return (
    <>
      <p role="status" className="text-muted">
        {found.close && found.total > 0
          ? `Nothing matches exactly. ${found.total === 1 ? 'This is' : 'These are'} close: ${count}.`
          : count}
      </p>
      {chips.length > 0 && (
        <ul aria-label="Chosen filters" className="mt-3 flex flex-wrap gap-2">
          {chips.map((c) => (
            <li key={c.label}>
              <Link
                href={shopSearchPath({ ...filters, page: 1, ...c.without })}
                className="flex min-h-11 items-center gap-2 rounded-full bg-green-tint px-4 text-sm font-semibold"
              >
                <span className="sr-only">Remove: </span>
                {c.label}
                <span aria-hidden>×</span>
              </Link>
            </li>
          ))}
          <li>
            <Link
              href={shopSearchPath({ q: filters.q, sort: filters.sort })}
              className="flex min-h-11 items-center px-2 text-sm font-semibold underline"
            >
              Clear all
            </Link>
          </li>
        </ul>
      )}
      {found.items.length > 0 ? (
        <div className="mt-5">
          <ItemGrid items={found.items} level="h2" showCity={several} first />
        </div>
      ) : (
        <Nothing filters={filters} total={found.total} filtered={chips.length > 0} />
      )}
      {pages > 1 && found.items.length > 0 && (
        <nav aria-label="Pages" className="mt-10 flex items-center justify-center gap-4">
          {found.page > 1 && (
            <Link
              rel="prev"
              href={shopSearchPath({ ...filters, page: found.page - 1 })}
              className={pager}
            >
              Previous
            </Link>
          )}
          <span>
            Page {found.page} of {pages}
          </span>
          {found.page < pages && (
            <Link
              rel="next"
              href={shopSearchPath({ ...filters, page: found.page + 1 })}
              className={pager}
            >
              Next
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

function Nothing({
  filters,
  total,
  filtered,
}: {
  filters: ShopFilters;
  total: number;
  filtered: boolean;
}) {
  // A page past the end: things sold since the link was made.
  if (total > 0)
    return (
      <Empty title="This page is empty now" href={shopSearchPath({ ...filters, page: 1 })}>
        Back to the first page
      </Empty>
    );
  if (filtered)
    return (
      <Empty
        title="Nothing fits all of that"
        hint="Take off a filter above, or start again with just your search."
        href={shopSearchPath({ q: filters.q })}
      >
        Clear all filters
      </Empty>
    );
  if (filters.q)
    return (
      <Empty
        title="We don’t have that right now"
        hint="Try fewer or simpler words, like “bike” or “table”. New things arrive every week."
        href={shopSearchPath({})}
      >
        See everything for sale
      </Empty>
    );
  return <p className="mt-10">Nothing for sale right now. New things arrive every week.</p>;
}

function Empty({
  title,
  hint,
  href,
  children,
}: {
  title: string;
  hint?: string;
  href: string;
  children: string;
}) {
  return (
    <div className="mt-8 max-w-md">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      {hint && <p className="mt-2">{hint}</p>}
      <Link
        href={href}
        className="mt-4 inline-flex min-h-11 items-center font-semibold text-green underline"
      >
        {children}
      </Link>
    </div>
  );
}

/** Each filter that is on, and what the search is without it. */
function chosen(f: ShopFilters, category?: string) {
  const chips: { label: string; without: Partial<ShopFilters> }[] = [];
  if (f.category) chips.push({ label: category ?? f.category, without: { category: undefined } });
  const price = priceRangeText(f.min, f.max);
  if (price) chips.push({ label: price, without: { min: undefined, max: undefined } });
  for (const c of f.conditions)
    chips.push({
      label: conditionInfo(c).label,
      without: { conditions: f.conditions.filter((x) => x !== c) },
    });
  for (const s of f.sizes)
    chips.push({ label: SIZE_LABELS[s], without: { sizes: f.sizes.filter((x) => x !== s) } });
  if (f.city) chips.push({ label: f.city, without: { city: undefined } });
  return chips;
}

const pager =
  'flex min-h-11 items-center rounded-full border border-line-strong bg-white px-5 font-semibold hover:border-ink';
