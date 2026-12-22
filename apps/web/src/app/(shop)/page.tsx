import Link from 'next/link';
import { connection } from 'next/server';
import { listStorefront, listStorefrontCities } from '@storage/api';
import { publicClient } from '@/lib/supabase/public';
import { ItemGrid } from './item-grid';

export const metadata = {
  title: { absolute: 'Storage.ai shop: local finds near you' },
  description: 'Gear, furniture and more from local households, ready to pick up.',
};

export default async function Shop({
  searchParams,
}: {
  searchParams: Promise<{ city?: string | string[] }>;
}) {
  // Always fresh: a sold thing must disappear at once.
  await connection();
  const db = publicClient();
  const cities = await listStorefrontCities(db);
  const asked = (await searchParams).city;
  // An unknown city, or one that just sold out, shows everything.
  const city = cities.find((c) => c === asked);
  const items = await listStorefront(db, city);
  const several = cities.length > 1;
  const from = city ?? (several ? null : cities[0]);
  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <h1 className="font-display text-4xl font-bold">
        {from ? `Local finds from ${from}` : several ? 'Local finds near you' : 'Local finds'}
      </h1>
      <p className="mt-2 text-muted">Pay online and pick it up at our unit.</p>
      {several && (
        <nav aria-label="City" className="mt-6 flex flex-wrap gap-2">
          {[undefined, ...cities].map((c) => (
            <Link
              key={c ?? 'all'}
              href={c ? `/?city=${encodeURIComponent(c)}` : '/'}
              aria-current={c === city ? 'page' : undefined}
              className={`min-h-11 rounded-full border px-4 py-2.5 text-sm font-semibold ${
                c === city ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white'
              }`}
            >
              {c ?? 'All cities'}
            </Link>
          ))}
        </nav>
      )}
      {items.length === 0 ? (
        <p className="mt-10">Nothing for sale right now. New things arrive every week.</p>
      ) : (
        <div className="mt-8">
          <ItemGrid items={items} level="h2" showCity={several} />
        </div>
      )}
    </main>
  );
}
