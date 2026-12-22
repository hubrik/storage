import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getStorefrontItem, listingPhotoUrl } from '@storage/api';
import { formatCents } from '@storage/core';
import { env } from '@/lib/env';
import { photoBase, publicClient } from '@/lib/supabase/public';
import { ListingPhoto } from '../../photo';
import { returnPeriod } from '../../returns';
import { BuyButton } from './buy-button';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const item = await getStorefrontItem(publicClient(), id);
  if (!item) return { title: 'Sold' };
  return {
    title: item.title,
    description:
      item.description ??
      `${item.title}, ${formatCents(item.price)}. ${item.pickup_city ? `Pick up in ${item.pickup_city}.` : 'Local pickup.'}`,
    alternates: { canonical: `${env.NEXT_PUBLIC_SITE_URL}/items/${item.id}` },
    openGraph: {
      title: item.title,
      images: item.photos[0] ? [listingPhotoUrl(photoBase(), item.photos[0])] : undefined,
    },
  };
}

export default async function ItemPage({ params }: Props) {
  await connection();
  const { id } = await params;
  const item = await getStorefrontItem(publicClient(), id);
  if (!item) notFound();
  const returns = await returnPeriod();
  const price = formatCents(item.price);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: item.title,
    description: item.description ?? undefined,
    image: item.photos.map((p) => listingPhotoUrl(photoBase(), p)),
    sku: item.id,
    itemCondition: 'https://schema.org/UsedCondition',
    offers: {
      '@type': 'Offer',
      price: (item.price / 100).toFixed(2),
      priceCurrency: 'CAD',
      availability: 'https://schema.org/InStoreOnly',
      url: `${env.NEXT_PUBLIC_SITE_URL}/items/${item.id}`,
    },
  };
  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <Link href="/" className="text-sm font-semibold text-green underline">
        All things for sale
      </Link>
      <div className="mt-4 grid gap-8 md:grid-cols-2">
        <div className="space-y-3">
          {item.photos.length === 0 ? (
            <ListingPhoto alt={item.title} />
          ) : (
            item.photos.map((p, i) => (
              <ListingPhoto
                key={p}
                path={p}
                alt={`${item.title}, photo ${i + 1}`}
                priority={i === 0}
              />
            ))
          )}
        </div>
        <div>
          <h1 className="font-display text-3xl font-bold">{item.title}</h1>
          <p className="mt-2 font-display text-2xl font-bold">{price}</p>
          {item.description && <p className="mt-4 whitespace-pre-line">{item.description}</p>}
          <BuyButton itemId={item.id} price={price} />
          <ul className="mt-6 space-y-1 text-sm text-muted">
            <li>
              Pick it up at our unit{item.pickup_city ? ` in ${item.pickup_city}` : ''} at a time
              you book after paying.
            </li>
            {returns && <li>Return it within {returns} for a full refund.</li>}
          </ul>
        </div>
      </div>
    </main>
  );
}
