import { listCustomerHistory, type HistoryEvent } from '@storage/api';
import {
  CUSTOMER_STATUS_LABELS,
  dateIn,
  formatCents,
  formatDay,
  OFFICE_TZ,
  timeIn,
  windowLabel,
} from '@storage/core';
import Link from 'next/link';
import { z } from 'zod';
import { SCAN_LABELS } from '@/lib/scan-labels';
import { loadCustomer } from '../customer';

export const metadata = { title: 'Customer’s history' };

const pageSchema = z.coerce.number().int().min(1).max(1000).catch(1);

const ACCEPTED = {
  agreement: 'Accepted the storage agreement',
  privacy: 'Accepted the privacy policy',
  buyer_terms: 'Accepted the buyer terms',
  app_terms: 'Accepted the app and plan terms',
};
const CHANNEL = { storefront: 'in the shop', ebay: 'on eBay', facebook: 'on Facebook' };
const BILL = {
  settled: 'nothing to charge',
  due: 'due',
  processing: 'charging the card',
  paid: 'paid',
  failed: 'payment failed',
  carried_over: 'moved to the next bill',
};
const PAYOUT = {
  requested: 'asked for',
  approved: 'approved',
  paid: 'paid',
  rejected: 'refused',
  failed: 'failed',
};

const monthOf = (period: string) =>
  new Date(`${period}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const count = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;
const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');

type Item = { id: string; title: string | null };

/** What to say about one event, in a line and a smaller line. */
function describe(e: HistoryEvent): { title: string; about?: string; items?: Item[] } {
  switch (e.kind) {
    case 'joined':
      return { title: 'Became a customer' };
    case 'accepted':
      return { title: ACCEPTED[e.accepted.kind], about: `Version ${e.accepted.version}` };
    case 'pickup_booked':
      return {
        title: `Booked a ${e.pickup.window_id ? 'drop-off' : 'pickup'} for ${formatDay(e.pickup.pickup_date)}`,
        about: join([e.pickup.address, e.pickup.status === 'cancelled' && 'cancelled later']),
      };
    case 'pickup_signed':
      return {
        title: e.pickup.window_id ? 'Drop-off signed off' : 'Pickup signed off',
        about: join([
          e.pickup.collected_count != null && count(e.pickup.collected_count),
          e.pickup.address,
        ]),
      };
    case 'collection': {
      const { window, status } = e.booking;
      return {
        title: `Booked a collection for ${windowLabel(window, window.site.timezone ?? OFFICE_TZ)}`,
        about: join([window.site.name, status === 'cancelled' && 'cancelled later']),
      };
    }
    case 'sold':
      return {
        title: `Sold ${CHANNEL[e.order.channel]} for ${formatCents(e.order.sale_price)}`,
        items: [e.order.item],
      };
    case 'refunded':
      return {
        title: `Sale of ${formatCents(e.order.sale_price)} refunded`,
        items: [e.order.item],
      };
    case 'bill':
      return {
        title: `Bill for ${monthOf(e.bill.period)}: ${formatCents(e.bill.total_charges)}`,
        about: join([
          e.bill.amount_due !== e.bill.total_charges &&
            `${formatCents(e.bill.amount_due)} to charge`,
          BILL[e.bill.status],
        ]),
      };
    case 'bill_paid':
      return {
        title: `Paid the bill for ${monthOf(e.bill.period)}`,
        about: formatCents(e.bill.amount_due),
      };
    case 'payout':
      return {
        title: `Payout of ${formatCents(e.payout.amount)}`,
        about: PAYOUT[e.payout.status],
      };
    case 'scan': {
      const s = e.scan;
      const from = s.from_status && CUSTOMER_STATUS_LABELS[s.from_status];
      const to = s.to_status && CUSTOMER_STATUS_LABELS[s.to_status];
      return {
        title: SCAN_LABELS[s.action] ?? s.action,
        about: join([
          s.from_location && s.to_location
            ? `${s.from_location.name} → ${s.to_location.name}`
            : (s.to_location?.name ?? (s.from_location && `from ${s.from_location.name}`)),
          to && from !== to && (from ? `${from} → ${to}` : to),
          s.actor?.full_name && `by ${s.actor.full_name}`,
          s.note,
        ]),
        items: e.items,
      };
    }
  }
}

export default async function CustomerHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { supabase, role, customer } = await loadCustomer((await params).id);
  const page = pageSchema.parse((await searchParams).page);
  const { events, more } = await listCustomerHistory(supabase, customer, page);
  const days = Map.groupBy(events, (e) => dateIn(OFFICE_TZ, new Date(e.at)));
  const base = `/admin/customers/${customer.id}/history`;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {role !== 'admin' && (
        <p className="text-sm text-muted">Only admins see bills and payouts here.</p>
      )}
      {events.length === 0 && <p className="text-muted">Nothing older.</p>}
      {[...days].map(([day, list]) => (
        <section key={day} aria-labelledby={`day-${day}`}>
          <h2 id={`day-${day}`} className="font-display text-lg font-bold">
            {formatDay(day)}
          </h2>
          <ol className="mt-2 flex flex-col divide-y divide-line rounded-xl border border-line bg-white px-4 text-sm">
            {list.map((e) => {
              const { title, about, items } = describe(e);
              return (
                <li key={e.key} className="flex justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {title}
                      {items && items.length > 1 && `: ${count(items.length)}`}
                    </p>
                    {items && <ItemLinks items={items} />}
                    {about && <p className="text-muted">{about}</p>}
                  </div>
                  <time dateTime={e.at} className="shrink-0 text-muted">
                    {timeIn(OFFICE_TZ, e.at)}
                  </time>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {(page > 1 || more) && (
        <nav aria-label="Pages" className="flex gap-4 text-sm">
          {page > 1 && (
            <Link href={`${base}?page=${page - 1}`} className="underline">
              Newer
            </Link>
          )}
          {more && (
            <Link href={`${base}?page=${page + 1}`} className="underline">
              Older
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}

const FEW = 5;

function ItemLinks({ items }: { items: Item[] }) {
  const links = (list: Item[]) =>
    list.map((item, i) => (
      <span key={`${item.id} ${i}`}>
        {i > 0 && ', '}
        <Link href={`/admin/inventory/${item.id}`} prefetch={false} className="underline">
          {item.title ?? 'Untitled item'}
        </Link>
      </span>
    ));
  if (items.length <= FEW + 1) return <p>{links(items)}</p>;
  return (
    <>
      <p>{links(items.slice(0, FEW))}</p>
      <details>
        <summary className="cursor-pointer text-muted">and {items.length - FEW} more</summary>
        {links(items.slice(FEW))}
      </details>
    </>
  );
}
