import Link from 'next/link';
import { connection } from 'next/server';
import { listStorefront } from '@storage/api';
import { formatCents } from '@storage/core';
import { publicClient } from '@/lib/supabase/public';
import { ListingPhoto } from './photo';

export const metadata = {
  title: { absolute: 'Storage.ai shop: local finds in Nelson, BC' },
  description: 'Gear, furniture and more from Nelson households, ready to pick up at our unit.',
};

export default async function Shop() {
  // Always fresh: a sold thing must disappear at once.
  await connection();
  const items = await listStorefront(publicClient());
  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <h1 className="font-display text-4xl font-bold">Local finds from Nelson</h1>
      <p className="mt-2 text-muted">Pay online and pick it up at our unit.</p>
      {items.length === 0 ? (
        <p className="mt-10">Nothing for sale right now. New things arrive every week.</p>
      ) : (
        <ul className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <li key={item.id}>
              <Link href={`/items/${item.id}`} className="group block">
                <ListingPhoto path={item.photos[0]} alt={item.title} />
                <h2 className="mt-3 font-semibold group-hover:underline">{item.title}</h2>
                <p className="font-display text-lg font-bold">{formatCents(item.price)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
