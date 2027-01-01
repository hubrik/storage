import { listingPhotoUrl, shippingText, type StorefrontItem } from '@storage/api';
import { conditionInfo, formatCents } from '@storage/core';
import Link from 'next/link';
import { PhotoButton } from '@/components/photo-button';
import { mineAmong } from '@/lib/mine';
import { photoBase } from '@/lib/supabase/public';
import { ListingPhoto } from './photo';

/** Things for sale as cards: two across on a phone. */
export async function ItemGrid({
  items,
  level: Heading,
  showCity,
  first,
}: {
  items: StorefrontItem[];
  level: 'h2' | 'h3';
  showCity?: boolean;
  /** The first things on the page: their photos load at once. */
  first?: boolean;
}) {
  const mine = await mineAmong(items.map((i) => i.id));
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
      {items.map((item, i) => (
        <li key={item.id} className="relative">
          <Link href={`/items/${item.id}`} className="group block rounded-xl">
            <ListingPhoto path={item.small_photos[0]} alt="" first={first && i < 4} />
            <Heading className="mt-2 font-semibold leading-snug group-hover:underline">
              {item.title}
            </Heading>
            <p className="font-display text-lg font-bold">{formatCents(item.price)}</p>
            <p className="text-sm text-muted">
              {conditionInfo(item.condition).label}
              {showCity && item.pickup_city && ` · ${item.pickup_city}`}
              {item.shipping_cents != null && ` · ${shippingText(item.shipping_cents)}`}
            </p>
            {mine.has(item.id) && (
              <p className="mt-1 inline-block rounded-full bg-green-tint px-3 py-1 text-sm font-semibold">
                Yours
              </p>
            )}
          </Link>
          {item.photos.length > 0 && (
            // Over the photo, letting taps beside the button through to the link.
            <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[4/3] *:pointer-events-auto">
              <PhotoButton
                title={item.title}
                href={`/items/${item.id}`}
                photos={item.photos.map((p, n) => ({
                  src: listingPhotoUrl(photoBase(), p),
                  small: listingPhotoUrl(photoBase(), item.small_photos[n] ?? p),
                }))}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** What the grid looks like while its things are on their way. */
export function GridPlaceholder({ count = 8 }: { count?: number }) {
  return (
    <div role="status">
      <span className="sr-only">Loading</span>
      <div
        aria-hidden
        className="grid grid-cols-2 gap-x-4 gap-y-6 motion-safe:animate-pulse lg:grid-cols-4"
      >
        {Array.from({ length: count }, (_, i) => (
          <div key={i}>
            <div className="aspect-[4/3] rounded-xl bg-line" />
            <div className="mt-3 h-4 w-3/4 rounded bg-line" />
            <div className="mt-2 h-5 w-1/3 rounded bg-line" />
          </div>
        ))}
      </div>
    </div>
  );
}
