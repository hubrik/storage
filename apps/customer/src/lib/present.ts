// How an item is described to its owner: group, label, colours, and a short line under the name.
import type { MyItem } from '@storage/api';
import {
  CUSTOMER_STATUS_LABELS,
  customerGroup,
  formatCents,
  type CustomerGroup,
} from '@storage/core';
import { statusColors } from '@storage/ui';

export const GROUPS: { key: 'all' | CustomerGroup; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'stored', label: 'Stored' },
  { key: 'for_sale', label: 'For sale' },
  { key: 'coming_home', label: 'Coming home' },
  { key: 'sold', label: 'Sold' },
  { key: 'other', label: 'On its way to us' },
];

export function placeName(item: {
  location: { name: string; kind: string } | null;
  in_own_place?: boolean;
}): string | null {
  if (!item.location) return null;
  // They named it themselves: "Bin 3", "Garage".
  if (item.in_own_place) return item.location.name;
  const kind = { bin: 'Bin', shelf: 'Shelf', spot: 'Oversized spot' }[item.location.kind];
  return kind ? `${kind} ${item.location.name}` : item.location.name;
}

export function present(item: MyItem) {
  const group = customerGroup(item.status);
  const colors = statusColors[group];
  let meta: string;
  switch (item.status) {
    case 'for_sale':
      meta = [
        item.list_price != null && formatCents(item.list_price),
        item.listed_at ? 'for sale' : 'we are checking it',
      ]
        .filter(Boolean)
        .join(' · ');
      break;
    case 'sold':
    case 'handed_over':
      meta = item.list_price != null ? `Sold for ${formatCents(item.list_price)}` : 'Sold';
      break;
    case 'return_requested':
      meta = 'We are getting it ready';
      break;
    case 'ready':
      meta = 'Ready to collect';
      break;
    default:
      meta = placeName(item) ?? CUSTOMER_STATUS_LABELS[item.status];
  }
  const label = item.in_own_place ? 'At your place' : CUSTOMER_STATUS_LABELS[item.status];
  return { group, label, fg: colors.fg, bg: colors.bg, meta };
}
