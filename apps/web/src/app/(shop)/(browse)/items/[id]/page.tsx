import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
import {
  getSendingDays,
  getSoldItem,
  getStorefrontItem,
  listingPhotoUrl,
  listShopQuestions,
  listSimilar,
  shippingText,
  type SoldItem,
} from '@storage/api';
import { conditionInfo, formatCents, sizeText } from '@storage/core';
import { env } from '@/lib/env';
import { mineAmong } from '@/lib/mine';
import { photoBase, publicClient } from '@/lib/supabase/public';
import { ItemGrid } from '../../item-grid';
import { ListingPhoto } from '../../photo';
import { returnPeriod } from '../../../returns';
import { AskForm } from './ask-form';
import { BuyButton } from './buy-button';
import { Gallery } from '@/components/gallery';
import { productJsonLd } from './json-ld';

type Props = { params: Promise<{ id: string }> };

// Once per visit, for the title and the page alike.
const getItem = cache((id: string) => getStorefrontItem(publicClient(), id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const item = await getItem(id);
  if (!item) return { title: 'Sold', robots: { index: false } };
  return {
    title: item.title,
    description:
      item.description ??
      `${item.title}, ${formatCents(item.price)}. ${item.shipping_cents != null ? 'Sent to you.' : item.pickup_city ? `Pick up in ${item.pickup_city}.` : 'Local pickup.'}`,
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
  const db = publicClient();
  const item = await getItem(id);
  if (!item) {
    const sold = await getSoldItem(db, id);
    if (!sold) notFound();
    return <Sold thing={sold} />;
  }
  // Its owner sends it, and it never comes to us.
  const shipping = item.shipping_cents ?? null;
  const [returns, questions, similar, days, mine] = await Promise.all([
    returnPeriod(),
    listShopQuestions(db, item.id),
    listSimilar(db, item),
    shipping === null ? null : getSendingDays(db),
    mineAmong([item.id]),
  ]);
  const price = formatCents(item.price);
  const total = formatCents(item.price + (shipping ?? 0));
  const condition = conditionInfo(item.condition);
  const size = sizeText(item);
  const photos = item.photos.map((p) => listingPhotoUrl(photoBase(), p));
  const small = item.small_photos.map((p) => listingPhotoUrl(photoBase(), p));
  const jsonLd = productJsonLd(item, {
    url: `${env.NEXT_PUBLIC_SITE_URL}/items/${item.id}`,
    photos,
  });
  return (
    <main className="mx-auto max-w-5xl px-5 py-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <Link
        href="/shop"
        className="inline-flex min-h-11 items-center text-sm font-semibold text-green underline"
      >
        All things for sale
      </Link>
      <div className="mt-2 grid gap-8 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        {photos.length === 0 ? (
          <ListingPhoto alt={item.title} />
        ) : (
          <Gallery photos={photos} small={small} title={item.title} />
        )}
        <div className="md:sticky md:top-6 md:self-start">
          <h1 className="font-display text-3xl font-bold">{item.title}</h1>
          <p className="mt-1 font-display text-3xl font-bold">{price}</p>
          {shipping !== null && <p>plus {shippingText(shipping)}</p>}
          <p className="mt-1 font-semibold">
            {condition.label} condition
            {item.color && <span className="font-normal text-muted"> · {item.color}</span>}
          </p>
          {mine.has(item.id) ? (
            <p className="mt-6 rounded-xl bg-green-tint px-4 py-3 font-semibold">
              This is yours, so you cannot buy it. Other people see a button to buy it here.{' '}
              <Link href={`/stuff/${item.id}`} className="underline">
                Open it in My stuff
              </Link>
            </p>
          ) : (
            <>
              <BuyButton itemId={item.id} price={total} />
              <p className="mt-2 text-sm text-muted">
                There is only one. By buying it you agree to our{' '}
                <Link href="/buyer-terms" className="underline">
                  buyer terms
                </Link>
                .
              </p>
            </>
          )}
          <dl className="mt-5 divide-y divide-line rounded-xl border border-line bg-white px-4">
            <Fact name={`Condition: ${condition.label.toLowerCase()}`}>
              {condition.meaning}
              {item.condition_note && (
                <span className="mt-1 block whitespace-pre-line text-ink">
                  {item.condition_note}
                </span>
              )}
            </Fact>
            {days && (
              <>
                <Fact name="Sold and sent by its owner">
                  They send it to you within {days.home_ship_days} days, anywhere in Canada. If they
                  do not, you get your money back.
                </Fact>
                <Fact name="If something is wrong">
                  Tell us on your order page within {days.home_arrive_days} days after it was sent.
                  We pay the seller after that. You cannot return it because you changed your mind.
                </Fact>
              </>
            )}
            {shipping === null && (
              <Fact name={item.pickup_city ? `Collect it in ${item.pickup_city}` : 'Collect it'}>
                Pick a time after you pay. We send the address with your receipt.
              </Fact>
            )}
            {returns && shipping === null && (
              <Fact name="Returns">
                Return it within {returns} of collecting it for a full refund.{' '}
                <Link href="/returns" className="underline">
                  How returns work
                </Link>
              </Fact>
            )}
          </dl>
        </div>
      </div>

      <section aria-labelledby="about" className="mt-10 max-w-2xl">
        <h2 id="about" className="font-display text-2xl font-bold">
          About it
        </h2>
        {item.description && <p className="mt-3 whitespace-pre-line">{item.description}</p>}
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
          <dt className="text-muted">Category</dt>
          <dd>{item.category_name}</dd>
          {item.brand && (
            <>
              <dt className="text-muted">Brand</dt>
              <dd>{item.brand}</dd>
            </>
          )}
          {item.model && (
            <>
              <dt className="text-muted">Model</dt>
              <dd>{item.model}</dd>
            </>
          )}
          {item.color && (
            <>
              <dt className="text-muted">Colour</dt>
              <dd>{item.color}</dd>
            </>
          )}
          {size && (
            <>
              <dt className="text-muted">Size</dt>
              <dd>{size}</dd>
            </>
          )}
        </dl>
      </section>

      {/* Nobody but its owner can answer, and they cannot yet. */}
      {shipping === null && (
        <section aria-labelledby="questions" className="mt-10">
          <h2 id="questions" className="font-display text-2xl font-bold">
            Questions and answers
          </h2>
          {questions.length > 0 && (
            <dl className="mt-3 max-w-2xl divide-y divide-line">
              {questions.map((q) => (
                <div key={q.id} className="py-3">
                  <dt className="whitespace-pre-line font-semibold">{q.question}</dt>
                  <dd className="mt-1 whitespace-pre-line">{q.answer}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mt-4">
            <AskForm itemId={item.id} questionId={randomUUID()} />
          </div>
        </section>
      )}

      {similar.length > 0 && (
        <section aria-labelledby="similar" className="mt-12">
          <h2 id="similar" className="mb-4 font-display text-2xl font-bold">
            More to look at
          </h2>
          <ItemGrid items={similar} level="h3" />
        </section>
      )}
    </main>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="py-3">
      <dt className="font-semibold">{name}</dt>
      <dd className="text-sm text-muted">{children}</dd>
    </div>
  );
}

async function Sold({ thing }: { thing: SoldItem }) {
  const similar = await listSimilar(publicClient(), thing, 8);
  return (
    <main className="mx-auto max-w-5xl px-5 py-12">
      <h1 className="font-display text-3xl font-bold">This one has sold</h1>
      <p className="mt-2">
        <strong>{thing.title}</strong> found a new home.
        {similar.length > 0 && ' These are still here.'}
      </p>
      {similar.length > 0 && (
        <div className="mt-8">
          <ItemGrid items={similar} level="h2" />
        </div>
      )}
      <Link
        href="/shop"
        className="mt-8 inline-flex min-h-11 items-center font-semibold text-green underline"
      >
        See everything for sale
      </Link>
    </main>
  );
}
