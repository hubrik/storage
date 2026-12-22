import type { StorefrontItem } from '@storage/api';
import { conditionInfo, formatCents } from '@storage/core';
import Link from 'next/link';
import { ListingPhoto } from './photo';

/** Things for sale as cards: two across on a phone. */
export function ItemGrid({
  items,
  level: Heading,
  showCity,
}: {
  items: StorefrontItem[];
  level: 'h2' | 'h3';
  showCity?: boolean;
}) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={`/items/${item.id}`} className="group block rounded-xl">
            <ListingPhoto path={item.photos[0]} alt="" />
            <Heading className="mt-2 font-semibold leading-snug group-hover:underline">
              {item.title}
            </Heading>
            <p className="font-display text-lg font-bold">{formatCents(item.price)}</p>
            <p className="text-sm text-muted">
              {conditionInfo(item.condition).label}
              {showCity && item.pickup_city && ` · ${item.pickup_city}`}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
