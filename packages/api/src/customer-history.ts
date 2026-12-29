// What happened with one customer: their things, pickups, collections, sales, bills and payouts.
import { dateIn, itemStatusSchema, OFFICE_TZ } from '@storage/core';
import { z } from 'zod';
import { statementStatusSchema } from './billing';
import type { StorageClient } from './client';
import { everyRow } from './rows';

const named = z.object({ name: z.string() }).nullable();
const titled = z.object({ id: z.uuid(), title: z.string().nullable() });

const scanSchema = z.object({
  id: z.uuid(),
  action: z.string(),
  occurred_at: z.string(),
  from_status: itemStatusSchema.nullable(),
  to_status: itemStatusSchema.nullable(),
  note: z.string().nullable(),
  item: titled,
  actor: z.object({ full_name: z.string().nullable() }).nullable(),
  from_location: named,
  to_location: named,
});

const pickupSchema = z.object({
  id: z.uuid(),
  created_at: z.string(),
  pickup_date: z.string(),
  /** Set for a drop-off. */
  window_id: z.uuid().nullable(),
  address: z.string(),
  status: z.enum(['booked', 'collected', 'cancelled']),
  signed_off_at: z.string().nullable(),
  collected_count: z.number().int().nullable(),
});

const bookingSchema = z.object({
  id: z.uuid(),
  created_at: z.string(),
  status: z.enum(['booked', 'completed', 'cancelled']),
  window: z.object({
    starts_at: z.string(),
    ends_at: z.string(),
    site: z.object({ name: z.string(), timezone: z.string().nullable() }),
  }),
});

const orderSchema = z.object({
  id: z.uuid(),
  created_at: z.string(),
  refunded_at: z.string().nullable(),
  sale_price: z.number().int(),
  channel: z.enum(['storefront', 'ebay', 'facebook']),
  item: titled,
});

const billSchema = z.object({
  id: z.uuid(),
  created_at: z.string(),
  period: z.string(),
  total_charges: z.number().int(),
  amount_due: z.number().int(),
  status: statementStatusSchema,
  paid_at: z.string().nullable(),
});

const payoutSchema = z.object({
  id: z.uuid(),
  created_at: z.string(),
  amount: z.number().int(),
  status: z.enum(['requested', 'approved', 'paid', 'rejected', 'failed']),
});

const acceptedSchema = z.object({
  kind: z.enum(['agreement', 'privacy', 'buyer_terms', 'app_terms']),
  version: z.number().int(),
  accepted_at: z.string(),
});

type Scan = z.infer<typeof scanSchema>;
export type HistoryEvent = { key: string; at: string } & (
  | { kind: 'scan'; scan: Omit<Scan, 'item'>; items: Scan['item'][] }
  | { kind: 'pickup_booked' | 'pickup_signed'; pickup: z.infer<typeof pickupSchema> }
  | { kind: 'collection'; booking: z.infer<typeof bookingSchema> }
  | { kind: 'sold' | 'refunded'; order: z.infer<typeof orderSchema> }
  | { kind: 'bill' | 'bill_paid'; bill: z.infer<typeof billSchema> }
  | { kind: 'payout'; payout: z.infer<typeof payoutSchema> }
  | { kind: 'accepted'; accepted: z.infer<typeof acceptedSchema> }
  | { kind: 'joined' }
);

/**
 * The newest first. Scans at the same moment stay in the order the database gave, where the same
 * scan on several things is together, so that no page repeats or skips one.
 */
export const newestFirst = (a: HistoryEvent, b: HistoryEvent) =>
  Date.parse(b.at) - Date.parse(a.at) || Number(a.kind === 'scan') - Number(b.kind === 'scan');

/** Scans in a row that did the same to several things become one: "Put in storage: 12 things". */
export function groupScans(events: HistoryEvent[]): HistoryEvent[] {
  const same = (e: Extract<HistoryEvent, { kind: 'scan' }>) =>
    JSON.stringify([
      e.scan.action,
      e.scan.from_status,
      e.scan.to_status,
      e.scan.from_location,
      e.scan.to_location,
      e.scan.actor,
      e.scan.note,
      dateIn(OFFICE_TZ, new Date(e.at)),
    ]);
  const out: HistoryEvent[] = [];
  for (const event of events) {
    const last = out.at(-1);
    if (event.kind === 'scan' && last?.kind === 'scan' && same(event) === same(last))
      out[out.length - 1] = { ...last, items: [...last.items, ...event.items] };
    else out.push(event);
  }
  return out;
}

/**
 * One page of a customer's history, newest first. Bills and payouts are only in it for admins: row
 * security gives staff none.
 */
export async function listCustomerHistory(
  db: StorageClient,
  customer: { id: string; created_at: string },
  page = 1,
  pageSize = 100,
) {
  const end = page * pageSize;
  const mine = customer.id;
  const [scans, pickups, bookings, orders, bills, payouts, accepted, terms] = await Promise.all([
    everyRow(
      (from, to) =>
        db
          .from('scan_events')
          .select(
            'id, action, occurred_at, from_status, to_status, note, item:items!inner(id, title), actor:profiles!scan_events_actor_id_fkey(full_name), from_location:locations!scan_events_from_location_id_fkey(name), to_location:locations!scan_events_to_location_id_fkey(name)',
          )
          .eq('item.owner_id', mine)
          .order('occurred_at', { ascending: false })
          .order('action')
          .order('to_status')
          .order('to_location_id')
          .order('id')
          .range(from, to),
      // One more, to know whether there is another page.
      end + 1,
    ),
    everyRow((from, to) =>
      db
        .from('pickups')
        .select(
          'id, created_at, pickup_date, window_id, address, status, signed_off_at, collected_count',
        )
        .eq('customer_id', mine)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      db
        .from('collection_bookings')
        .select(
          'id, created_at, status, window:collection_windows!inner(starts_at, ends_at, site:locations!inner(name, timezone))',
        )
        .eq('customer_id', mine)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      db
        .from('orders')
        .select('id, created_at, refunded_at, sale_price, channel, item:items!inner(id, title)')
        .eq('item.owner_id', mine)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      db
        .from('statements')
        .select('id, created_at, period, total_charges, amount_due, status, paid_at')
        .eq('customer_id', mine)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      db
        .from('payouts')
        .select('id, created_at, amount, status')
        .eq('customer_id', mine)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      db
        .from('agreement_acceptances')
        .select('kind, version, accepted_at')
        .eq('customer_id', mine)
        .order('kind')
        .order('version')
        .range(from, to),
    ),
    everyRow((from, to) =>
      db
        .from('app_terms_acceptances')
        .select('kind, version, accepted_at')
        .eq('customer_id', mine)
        .order('version')
        .range(from, to),
    ),
  ]);

  const events: HistoryEvent[] = [
    { key: 'joined', at: customer.created_at, kind: 'joined' },
    ...z
      .array(scanSchema)
      .parse(scans)
      .map(({ item, ...scan }) => ({
        key: scan.id,
        at: scan.occurred_at,
        kind: 'scan' as const,
        scan,
        items: [item],
      })),
    ...z
      .array(pickupSchema)
      .parse(pickups)
      .flatMap((pickup): HistoryEvent[] => [
        { key: `${pickup.id} booked`, at: pickup.created_at, kind: 'pickup_booked', pickup },
        ...(pickup.signed_off_at
          ? [
              {
                key: `${pickup.id} signed`,
                at: pickup.signed_off_at,
                kind: 'pickup_signed' as const,
                pickup,
              },
            ]
          : []),
      ]),
    ...z
      .array(bookingSchema)
      .parse(bookings)
      .map((booking) => ({
        key: booking.id,
        at: booking.created_at,
        kind: 'collection' as const,
        booking,
      })),
    ...z
      .array(orderSchema)
      .parse(orders)
      .flatMap((order): HistoryEvent[] => [
        { key: `${order.id} sold`, at: order.created_at, kind: 'sold', order },
        ...(order.refunded_at
          ? [
              {
                key: `${order.id} refunded`,
                at: order.refunded_at,
                kind: 'refunded' as const,
                order,
              },
            ]
          : []),
      ]),
    ...z
      .array(billSchema)
      .parse(bills)
      .flatMap((bill): HistoryEvent[] => [
        { key: `${bill.id} bill`, at: bill.created_at, kind: 'bill', bill },
        ...(bill.paid_at
          ? [{ key: `${bill.id} paid`, at: bill.paid_at, kind: 'bill_paid' as const, bill }]
          : []),
      ]),
    ...z
      .array(payoutSchema)
      .parse(payouts)
      .map((payout) => ({
        key: payout.id,
        at: payout.created_at,
        kind: 'payout' as const,
        payout,
      })),
    ...z
      .array(acceptedSchema)
      .parse([...accepted, ...terms])
      .map((a) => ({
        key: `${a.kind} ${a.version}`,
        at: a.accepted_at,
        kind: 'accepted' as const,
        accepted: a,
      })),
  ];
  events.sort(newestFirst);
  return { events: groupScans(events.slice(end - pageSize, end)), more: events.length > end };
}
