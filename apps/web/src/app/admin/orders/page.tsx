import { listOrders, type OrderRow } from '@storage/api';
import Link from 'next/link';
import { formatCents, OFFICE_TZ } from '@storage/core';
import { requireTeam } from '@/lib/auth';
import { CancelOrderForm } from './cancel-form';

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
  // A server component renders once per request, so the time is read once here.
  const now = new Date().getTime();
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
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
              {orders.map((o) => (
                <tr key={o.id} className="border-b border-line last:border-0">
                  <td className="p-3 font-semibold">{o.item?.title ?? 'Item'}</td>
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
                      className={`rounded-full px-2 py-1 text-xs font-semibold ${STATUS[o.status].tone}`}
                    >
                      {o.returned_at ? 'Returned' : STATUS[o.status].label}
                    </span>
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
                        <span className="sr-only"> for {o.item?.title ?? 'this order'}</span>
                      </a>
                    )}
                  </td>
                  {role === 'admin' && (
                    <td className="p-3">
                      {o.status === 'paid' && (
                        <CancelOrderForm orderId={o.id} title={o.item?.title ?? 'item'} />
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
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
