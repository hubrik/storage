import type { AdminHostPayment } from '@storage/api';
import { formatCents, hostBillWords, hostPeriod, OFFICE_TZ } from '@storage/core';
import Link from 'next/link';
import { LetGoForm, PayBackForm, TryAgainForm } from './payment-forms';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: OFFICE_TZ,
  });

function standing(p: AdminHostPayment): string {
  if (p.dispute === 'open') return 'Disputed. Answer it in Stripe.';
  if (p.dispute === 'lost') return 'Disputed, and the bank gave it back.';
  switch (p.status) {
    case 'paid':
      return p.refunded_cents > 0 ? `Paid. ${formatCents(p.refunded_cents)} went back.` : 'Paid';
    case 'waived':
      return 'Let go';
    case 'failed':
      return p.next_try_at
        ? `The card did not work. Next try ${day(p.next_try_at)}.`
        : 'The card did not work. We stopped trying.';
    case 'processing':
      return 'Being charged';
    default:
      return p.last_error
        ? `Waits for the host’s Stripe account. Next try ${p.next_try_at ? day(p.next_try_at) : 'soon'}.`
        : 'To be charged within the hour';
  }
}

/** Payments for storage with a host, with what an admin can do about each. */
export function HostPaymentList({
  payments,
  showHost,
}: {
  payments: AdminHostPayment[];
  showHost?: boolean;
}) {
  return (
    <ul className="divide-y divide-line">
      {payments.map((p) => {
        const left = p.amount_cents - p.refunded_cents;
        const again = p.status === 'failed' || (p.status === 'due' && !!p.last_error);
        return (
          <li key={p.id} className="flex flex-col gap-2 py-3">
            <div>
              <p className="flex justify-between gap-4 font-semibold">
                <span>
                  <Link href={`/admin/customers/${p.renter_id}`} className="underline">
                    {p.renter ?? 'Customer'}
                  </Link>
                  {showHost && p.application_id && (
                    <>
                      {' at '}
                      <Link href={`/admin/hosts/${p.application_id}`} className="underline">
                        {p.host ?? 'a host'}
                      </Link>
                    </>
                  )}
                </span>
                <span>{formatCents(p.amount_cents)}</span>
              </p>
              <p className={p.status === 'failed' || p.dispute === 'open' ? 'text-danger' : ''}>
                {standing(p)}
              </p>
              <p className="text-sm text-muted">
                {p.from && p.to && `${hostPeriod(p.from, p.to)}. `}
                {p.lines.map(hostBillWords).join(', ')}
              </p>
              <p className="text-sm text-muted">
                Host {formatCents(p.host_cents)}
                {p.host_back_cents > 0 && `, of which ${formatCents(p.host_back_cents)} went back`}.
                Ours {formatCents(p.share_cents)}.
              </p>
              {p.last_error && p.status !== 'paid' && (
                <p className="text-sm break-words text-muted">Stripe says: {p.last_error}</p>
              )}
            </div>
            {again && (
              <div className="flex flex-wrap gap-3">
                <TryAgainForm id={p.id} />
                <LetGoForm id={p.id} amount={formatCents(p.amount_cents)} />
              </div>
            )}
            {p.status === 'paid' && !p.dispute && left > 0 && (
              // Another amount is another form, with an id of its own.
              <PayBackForm key={left} id={p.id} left={(left / 100).toFixed(2)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
