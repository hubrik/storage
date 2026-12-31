import {
  homeDay,
  homeListingsToCheck,
  homeSalesFor,
  homeSaleState,
  listOrders,
  shippingText,
  type AdminHomeSale,
  type HomeListingToCheck,
  type OrderRow,
} from '@storage/api';
import Link from 'next/link';
import { formatCents, OFFICE_TZ } from '@storage/core';
import { requireTeam } from '@/lib/auth';
import { CancelOrderForm } from './cancel-form';
import { BlockForm, PaySellerForm } from './home-forms';

export const metadata = { title: 'Orders' };

const STATUS: Record<OrderRow['status'], { label: string; tone: string }> = {
  paid: { label: 'To collect', tone: 'bg-sale-tint text-sale' },
  handed_over: { label: 'Collected', tone: 'bg-green-tint text-green-dark' },
  refunded: { label: 'Refunded', tone: 'bg-paper text-muted' },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-CA', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: OFFICE_TZ,
  });

const HOME_STATUS: Record<ReturnType<typeof homeSaleState>, { label: string; tone: string }> = {
  to_send: { label: 'Seller sends it', tone: STATUS.paid.tone },
  sent: { label: 'On its way', tone: STATUS.paid.tone },
  problem: { label: 'Problem', tone: 'bg-danger text-white' },
  done: { label: 'Arrived', tone: STATUS.handed_over.tone },
  cancelled: { label: 'Refunded', tone: STATUS.refunded.tone },
};

/** Where a thing is that its seller sends, and what the buyer says about it. */
function FromHome({ sale: s }: { sale: AdminHomeSale }) {
  const state = homeSaleState(s);
  return (
    <div className="mt-1 max-w-xs text-muted">
      <Link
        href={`/admin/customers/${s.owner_id}`}
        className="font-semibold text-green-dark underline"
      >
        Its seller
      </Link>
      {state === 'to_send' && <p>To send by {homeDay(s.ship_by)}</p>}
      {s.shipped_at && (
        <p>
          Sent {homeDay(s.shipped_at)} {[s.carrier, s.tracking].filter(Boolean).join(' · ')}
        </p>
      )}
      {s.problem && <p className="whitespace-pre-line text-ink">The buyer: {s.problem}</p>}
      {s.cancelled_at && !s.refunded_at && (
        <p className="font-semibold text-danger">
          The refund is on its way.{s.refund_error && ` Stripe says: ${s.refund_error}`}
        </p>
      )}
    </div>
  );
}

function InShopFromHome({ listings }: { listings: HomeListingToCheck[] }) {
  if (listings.length === 0) return null;
  return (
    <section aria-labelledby="from-home" className="space-y-3 pt-4">
      <h2 id="from-home" className="font-display text-xl font-bold">
        In the shop from people&apos;s homes
      </h2>
      <p className="text-muted">
        They put these in the shop themselves, and nobody here checked them. Take out what should
        not be sold.
      </p>
      <ul className="divide-y divide-line rounded-xl border border-line bg-white">
        {listings.map((l) => (
          <li key={l.item_id} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div>
              {l.blocked_at ? (
                <p className="font-semibold">{l.title}</p>
              ) : (
                <Link href={`/items/${l.item_id}`} className="font-semibold underline">
                  {l.title}
                </Link>
              )}
              <p className="text-sm text-muted">
                {formatCents(l.price_cents)}, {shippingText(l.shipping_cents)} ·{' '}
                <Link href={`/admin/customers/${l.seller_id}`} className="underline">
                  {l.seller ?? 'Seller'}
                </Link>
              </p>
              {l.blocked_reason && (
                <p className="text-sm text-danger">Taken out: {l.blocked_reason}</p>
              )}
            </div>
            <BlockForm itemId={l.item_id} title={l.title} blocked={!!l.blocked_at} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A dispute, or a partial refund made in Stripe: what an admin still has to do about it. */
function MoneyTrouble({ order: o }: { order: OrderRow }) {
  const refunded = Object.values(o.stripe_refunds).reduce((sum, cents) => sum + cents, 0);
  const lines: string[] = [];
  if (o.dispute_status === 'open')
    lines.push(
      `The buyer disputed ${formatCents(o.dispute_amount ?? o.sale_price)}. Answer it in Stripe${
        o.dispute_due_at ? ` by ${when(o.dispute_due_at)}` : ''
      }.${o.status === 'paid' ? ' Do not hand it over.' : ''}`,
    );
  if (o.dispute_status === 'lost' && o.status !== 'refunded')
    lines.push(
      `Dispute lost: the bank took back ${formatCents(o.dispute_amount ?? 0)}. If the owner should share that, add an adjustment on the Billing page.`,
    );
  if (refunded > 0 && o.status !== 'refunded')
    lines.push(
      `${formatCents(refunded)} was refunded in Stripe. If the owner should share that, add an adjustment on the Billing page.`,
    );
  return lines.map((line) => (
    <p key={line} className="mt-1 max-w-xs font-semibold text-danger">
      {line}
    </p>
  ));
}

export default async function OrdersPage() {
  const { supabase, role } = await requireTeam();
  const orders = await listOrders(supabase);
  const [homeSales, listings] =
    role === 'admin'
      ? await Promise.all([
          homeSalesFor(
            supabase,
            orders.map((o) => o.id),
          ),
          homeListingsToCheck(supabase),
        ])
      : [new Map<string, AdminHomeSale>(), []];
  // A server component renders once per request, so the time is read once here.
  const now = new Date().getTime();
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <h1 className="font-display text-3xl font-bold">Orders</h1>
      {orders.length === 0 ? (
        <p className="text-muted">No orders yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Orders, newest first</caption>
            <thead className="border-b border-line text-muted">
              <tr>
                <th scope="col" className="p-3">
                  Thing
                </th>
                <th scope="col" className="p-3">
                  Buyer
                </th>
                <th scope="col" className="p-3">
                  Price
                </th>
                <th scope="col" className="p-3">
                  Paid
                </th>
                <th scope="col" className="p-3">
                  Status
                </th>
                {role === 'admin' && (
                  <th scope="col" className="p-3">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const home = homeSales.get(o.id);
                const title = home?.title ?? o.item?.title ?? 'Item';
                const status = home ? HOME_STATUS[homeSaleState(home)] : STATUS[o.status];
                return (
                  <tr key={o.id} className="border-b border-line last:border-0">
                    <td className="p-3 font-semibold">{title}</td>
                    <td className="p-3">
                      {o.buyer_name ?? 'Buyer'}
                      <div className="text-muted">
                        {[o.buyer_email, o.buyer_phone].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="p-3">{formatCents(o.sale_price)}</td>
                    <td className="p-3">{when(o.created_at)}</td>
                    <td className="p-3">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-semibold ${status.tone}`}
                      >
                        {o.returned_at ? 'Returned' : status.label}
                      </span>
                      {home && <FromHome sale={home} />}
                      <MoneyTrouble order={o} />
                      {o.refund_reason && <div className="mt-1 text-muted">{o.refund_reason}</div>}
                      {o.returned_at && o.item && (
                        <Link
                          href={`/admin/inventory/${o.item.id}`}
                          className="mt-1 block font-semibold text-green-dark underline"
                        >
                          Put it back in storage
                          <span className="sr-only"> ({o.item.title ?? 'item'})</span>
                        </Link>
                      )}
                      {o.status === 'paid' && (
                        // eBay and Facebook buyers get no order email: staff book their collection
                        // time on the buyer's order page, once they have agreed one.
                        <a
                          href={`/orders/${o.buyer_token}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 block font-semibold text-green-dark underline"
                        >
                          {o.channel === 'storefront'
                            ? 'Buyer’s order page'
                            : 'Book a collection time'}
                          <span className="sr-only"> for {title}</span>
                        </a>
                      )}
                    </td>
                    {role === 'admin' && (
                      <td className="p-3">
                        {o.status === 'paid' && !home?.cancelled_at && (
                          <CancelOrderForm orderId={o.id} title={title} fromHome={!!home} />
                        )}
                        {home && homeSaleState(home) === 'problem' && home.shipped_at && (
                          <PaySellerForm orderId={o.id} title={title} />
                        )}
                        {o.status === 'handed_over' &&
                          o.return_window_ends_at &&
                          new Date(o.return_window_ends_at).getTime() > now && (
                            <CancelOrderForm
                              orderId={o.id}
                              title={o.item?.title ?? 'item'}
                              takeBack
                            />
                          )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <InShopFromHome listings={listings} />
    </div>
  );
}
