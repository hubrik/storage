import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getBuyerOrder } from '@storage/api';
import { firstName, formatCents, OFFICE_TZ, windowLabel } from '@storage/core';
import { RefreshSoon } from '@/components/refresh-soon';
import { publicClient } from '@/lib/supabase/public';
import { BookForm } from './book-form';
import { SentByOwner } from './sent-by-owner';
import { SiteAddress, SiteContact } from './pickup-site';

// The token is the buyer's secret: keep the page out of search engines and shared caches.
export const metadata = { title: 'Your order', robots: { index: false, follow: false } };

const date = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleDateString('en-CA', {
    timeZone,
    month: 'long',
    day: 'numeric',
  });

const REFUND_REASONS = {
  already_sold: 'Someone else bought it a moment before you, so we sent your money back.',
  returned: 'You returned it.',
  cancelled: 'We cancelled this order before it was collected.',
};

type Order = NonNullable<Awaited<ReturnType<typeof getBuyerOrder>>>['order'];

/** The return period starts when the buyer collects it, so before that there is no date yet. */
function ReturnLine({
  order,
  timeZone,
}: {
  order: Extract<Order, { state: 'paid' | 'handed_over' }>;
  timeZone: string;
}) {
  if (order.return_window_days === 0) return null;
  const ends = order.return_window_ends_at;
  return (
    <p className="mt-6 text-sm text-muted">
      Changed your mind?{' '}
      {ends
        ? `You can return it until ${date(ends, timeZone)}.${
            order.site?.address ? ` Bring it back to ${order.site.address}.` : ''
          }`
        : `You can return it within ${
            order.return_window_days === 1 ? '1 day' : `${order.return_window_days} days`
          } of collecting it.`}{' '}
      <Link href="/returns" className="underline">
        How returns work
      </Link>
    </p>
  );
}

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ paid?: string }>;
}) {
  const { token } = await params;
  const { paid } = await searchParams;
  const view = await getBuyerOrder(publicClient(), token);
  if (!view) notFound();
  const { order, slots } = view;

  if (order.state === 'pending') {
    return (
      <main className="mx-auto max-w-xl px-5 py-16">
        {paid ? <RefreshSoon /> : null}
        <h1 className="font-display text-3xl font-bold">
          {paid ? 'Confirming your payment…' : 'Order not found'}
        </h1>
        <p className="mt-2">
          {paid
            ? 'This takes a few seconds. This page updates by itself.'
            : 'Check the link in your email.'}
        </p>
      </main>
    );
  }
  if (order.state === 'refunded') {
    return (
      <main className="mx-auto max-w-xl px-5 py-16">
        <h1 className="font-display text-3xl font-bold">Your payment is refunded</h1>
        <p className="mt-2">
          {order.title ? <strong>{order.title}. </strong> : null}
          {order.sending
            ? (order.sending.reason ?? 'This order was cancelled.')
            : order.why && REFUND_REASONS[order.why]}
        </p>
        <p className="mt-2">
          {order.amount ? `We refunded ${formatCents(order.amount)} in full. ` : ''}It reaches your
          card in 5 to 10 days.
        </p>
        <SiteContact site={order.site} />
      </main>
    );
  }
  const booking = order.booking;
  const timeZone = order.site?.timezone ?? OFFICE_TZ;
  return (
    <main className="mx-auto max-w-xl px-5 py-12">
      <h1 className="font-display text-3xl font-bold">
        {order.state === 'handed_over'
          ? order.sending
            ? 'Enjoy it!'
            : 'Collected. Enjoy it!'
          : `Thanks${order.buyer_name ? `, ${firstName(order.buyer_name)}` : ''}!`}
      </h1>
      <p className="mt-2">
        You paid {formatCents(order.amount)} for <strong>{order.title ?? 'your item'}</strong>. We
        sent a receipt to your email.
      </p>
      {order.sending && (
        <SentByOwner
          key={order.sending.problem}
          token={token}
          sending={order.sending}
          done={order.state === 'handed_over'}
        />
      )}
      {order.state === 'paid' && !order.sending && (
        <section className="mt-8 rounded-xl border border-line bg-white p-5">
          <h2 className="font-display text-xl font-bold">Collect it at our unit</h2>
          <SiteAddress site={order.site} />
          {booking ? (
            <p className="mt-2">
              Booked: <strong>{windowLabel(booking, timeZone)}</strong>
              <br />
              Bring this page or your email.
            </p>
          ) : (
            <p className="mt-2">Book a time and we will have it ready at the front.</p>
          )}
          {slots.length > 0 ? (
            <BookForm
              token={token}
              current={booking?.window_id}
              slots={slots.map((s) => ({
                id: s.window_id,
                label: windowLabel(s, timeZone),
              }))}
            />
          ) : (
            !booking && (
              <p className="mt-3 text-muted">
                No times are open right now. We will email you when there are.
              </p>
            )
          )}
        </section>
      )}
      <ReturnLine order={order} timeZone={timeZone} />
      <div className="text-sm text-muted">
        <SiteContact site={order.site} />
      </div>
    </main>
  );
}
