import Link from 'next/link';
import { connection } from 'next/server';
import { searchShop } from '@storage/api';
import { readShopFilters, shopSearchPath } from '@storage/core';
import { publicClient } from '@/lib/supabase/public';
import { ItemGrid } from '../item-grid';
import { Filters } from '../search/filters';

export const metadata = {
  title: { absolute: 'STOR.IST shop: local finds near you' },
  alternates: { canonical: '/shop' },
  description: 'Gear, furniture and more from local households, ready to pick up.',
};

export default async function ShopPage() {
  // Always fresh: a sold thing must disappear at once.
  await connection();
  const shop = await searchShop(publicClient(), {}, { pageSize: 8 });
  const { categories, conditions, sizes, cities } = shop;
  const several = cities.length > 1;
  const only = several ? undefined : shop.cities[0]?.key;
  return (
    <main className="mx-auto max-w-5xl px-5 py-8 sm:py-10">
      <h1 className="font-display text-4xl font-bold">
        {only ? `Local finds from ${only}` : several ? 'Local finds near you' : 'Local finds'}
      </h1>
      <p className="mt-2 text-muted">
        Pay online and pick it up at our unit, or have its owner send it.
      </p>
      {shop.total === 0 ? (
        <p className="mt-10">Nothing for sale right now. New things arrive every week.</p>
      ) : (
        <>
          {several && (
            <nav aria-label="City" className="mt-6 flex flex-wrap gap-2">
              {shop.cities.map((c) => (
                <Link key={c.key} href={shopSearchPath({ city: c.key })} className={pill}>
                  {c.key}
                </Link>
              ))}
            </nav>
          )}
          {shop.categories.length > 1 && (
            <nav aria-labelledby="categories" className="mt-8">
              <h2 id="categories" className="font-display text-2xl font-bold">
                Categories
              </h2>
              <ul className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {shop.categories.map((c) => (
                  <li key={c.slug}>
                    <Link
                      href={shopSearchPath({ category: c.slug })}
                      className="flex h-full min-h-16 flex-col justify-center rounded-xl border border-line-strong bg-white px-4 py-3 hover:border-ink"
                    >
                      <span className="font-semibold leading-snug">{c.name}</span>
                      <span className="text-sm text-muted">
                        {c.count === 1 ? '1 thing' : `${c.count} things`}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <div className="mt-10 items-start gap-8 lg:grid lg:grid-cols-[15rem_1fr]">
            {/* The results are on the search page, where the same filters stay beside them. */}
            <Filters
              filters={readShopFilters({})}
              choices={{ categories, conditions, sizes, cities }}
            />
            <section aria-labelledby="just-in" className="mt-8 lg:mt-0">
              <h2 id="just-in" className="mb-4 font-display text-2xl font-bold">
                Just in
              </h2>
              <ItemGrid items={shop.items} level="h3" showCity={several} first />
              {shop.total > shop.items.length && (
                <Link href={shopSearchPath({})} className={`${pill} mt-8 inline-block`}>
                  See all {shop.total.toLocaleString('en-CA')} things
                </Link>
              )}
            </section>
          </div>
        </>
      )}
    </main>
  );
}

const pill =
  'min-h-11 rounded-full border border-line-strong bg-white px-4 py-2.5 text-sm font-semibold hover:border-ink';
