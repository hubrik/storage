import { z } from 'zod';

/**
 * Item statuses and allowed transitions, mirroring docs/build-plan.md.
 * Postgres (`transition_item`) is the source of truth; this copy lets apps
 * show and hide actions. A test keeps the two in step.
 */
export const ITEM_STATUSES = [
  'expected',
  'in_transit',
  'stored',
  'for_sale',
  'sold',
  'handed_over',
  'return_requested',
  'ready',
  'returned',
] as const;
export const itemStatusSchema = z.enum(ITEM_STATUSES);
export type ItemStatus = z.infer<typeof itemStatusSchema>;

/** `null` stands for a brand-new item that has no status yet. */
export const ALLOWED_TRANSITIONS: ReadonlyArray<readonly [ItemStatus | null, ItemStatus]> = [
  [null, 'expected'],
  ['expected', 'in_transit'],
  ['in_transit', 'expected'],
  [null, 'in_transit'],
  ['in_transit', 'stored'],
  [null, 'stored'],
  ['stored', 'for_sale'],
  ['for_sale', 'stored'],
  ['for_sale', 'sold'],
  ['sold', 'handed_over'],
  ['handed_over', 'stored'],
  ['sold', 'for_sale'],
  ['stored', 'return_requested'],
  ['for_sale', 'return_requested'],
  ['return_requested', 'ready'],
  ['return_requested', 'stored'],
  ['ready', 'stored'],
  ['ready', 'returned'],
  ['stored', 'returned'],
  // A thing at home that its owner sold themselves.
  ['stored', 'handed_over'],
  ['return_requested', 'returned'],
];

export function canTransition(from: ItemStatus | null, to: ItemStatus): boolean {
  return ALLOWED_TRANSITIONS.some(([f, t]) => f === from && t === to);
}

/** What the customer sees: plain words, no internal names. */
export const CUSTOMER_STATUS_LABELS: Record<ItemStatus, string> = {
  expected: 'Awaiting pickup',
  in_transit: 'In transit',
  stored: 'Stored',
  for_sale: 'For sale',
  sold: 'Sold',
  handed_over: 'Sold',
  return_requested: 'Coming home',
  ready: 'Ready to collect',
  returned: 'Returned',
};

/** Gallery groups in the customer app. */
export type CustomerGroup = 'stored' | 'for_sale' | 'coming_home' | 'sold' | 'other';
export function customerGroup(status: ItemStatus): CustomerGroup {
  switch (status) {
    case 'stored':
      return 'stored';
    case 'for_sale':
      return 'for_sale';
    case 'return_requested':
    case 'ready':
      return 'coming_home';
    case 'sold':
    case 'handed_over':
      return 'sold';
    default:
      return 'other';
  }
}
