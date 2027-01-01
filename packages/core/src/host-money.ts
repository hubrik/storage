// Paying for storage with a host, in words for the one who pays, the host and the team. Shared by the
// app and the website. The database decides what is paid; this only says it.
import { formatCents, type Cents } from './money';
import { OFFICE_TZ } from './time';

export const HOST_CHARGE_STATUSES = ['due', 'processing', 'paid', 'failed', 'waived'] as const;
export type HostChargeStatus = (typeof HOST_CHARGE_STATUSES)[number];

export const HOST_BILL_PARTS = ['bin_rent', 'large_rent', 'bin_intake', 'large_intake'] as const;
export type HostBillLine = {
  what: (typeof HOST_BILL_PARTS)[number];
  count: number;
  each_cents: Cents;
  cents: Cents;
};

/** "2 bins at $18 a month", "Taking in 1 large thing" */
export function hostBillWords({ what, count, each_cents }: HostBillLine): string {
  const one = what.startsWith('bin') ? 'bin' : 'large thing';
  const things = `${count} ${count === 1 ? one : `${one}s`}`;
  return what.endsWith('_rent')
    ? `${things} at ${formatCents(each_cents)} a month`
    : `Taking in ${things}`;
}

const dayWords = (day: string, year = false) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    day: 'numeric',
    ...(year && { year: 'numeric' }),
    timeZone: 'UTC',
  });

/** "January 5 to February 4, 2027". The day it ends on is in the next month already. */
export function hostPeriod(from: string, to: string): string {
  const last = new Date(Date.parse(`${to}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return from === last ? dayWords(last, true) : `${dayWords(from)} to ${dayWords(last, true)}`;
}

/** Before they ask a host, and again before their yes at the door. */
export const HOST_PAY_WORDS =
  'You pay nothing now. Your card is charged when you both confirm what came in, and then each month on the same day.';

/** "Next payment: $48 on February 5." With a last day before it, there is none. */
export function nextRentLine(
  rent: { month_cents: Cents; paid_to: string },
  endsOn: string | null,
): string | null {
  if (rent.month_cents === 0 || (endsOn && endsOn <= rent.paid_to)) return null;
  // The last month can be a shorter one, so no amount.
  const [y, m, d] = rent.paid_to.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
  return endsOn && endsOn < next.toISOString().slice(0, 10)
    ? `Next payment: ${dayWords(rent.paid_to)}, for the days until ${dayWords(endsOn)}.`
    : `Next payment: ${formatCents(rent.month_cents)} on ${dayWords(rent.paid_to)}.`;
}

type Paid = {
  status: HostChargeStatus;
  amount_cents: Cents;
  refunded_cents: Cents;
  next_try_at: string | null;
  dispute: 'open' | 'won' | 'lost' | null;
};

/** How a payment stands, for the one who pays. */
export function hostPaymentStatus(p: Paid): string {
  if (p.dispute === 'open') return 'Your bank is looking into it';
  if (p.dispute === 'lost' || (p.refunded_cents > 0 && p.refunded_cents >= p.amount_cents))
    return 'Paid back to you';
  switch (p.status) {
    case 'paid':
      return p.refunded_cents > 0
        ? `Paid. ${formatCents(p.refunded_cents)} paid back to you.`
        : 'Paid';
    case 'failed':
      return p.next_try_at
        ? `Card payment failed. We try again on ${new Date(p.next_try_at).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: OFFICE_TZ })}, or as soon as you change your card.`
        : 'Card payment failed. Change your card, and we try again at once.';
    case 'waived':
      return 'Nothing to pay';
    default:
      return 'Being charged';
  }
}

/** The same for the host: only whether they get it. */
export function hostEarningStatus(p: {
  status: HostChargeStatus;
  host_cents: Cents;
  host_back_cents: Cents;
}): string {
  if (p.host_back_cents > 0)
    return p.host_back_cents >= p.host_cents
      ? 'Went back'
      : `Paid. ${formatCents(p.host_back_cents)} of it went back.`;
  if (p.status === 'paid') return 'Paid to you';
  return p.status === 'failed'
    ? 'Not paid yet. We are asking for it, so you do not have to.'
    : 'On its way';
}

/** "STOR.IST keeps 20% of the rent. ..." */
export const hostShareLine = (bps: number): string =>
  bps === 0
    ? 'All of the rent, and all of what you ask for taking things in, is yours.'
    : `STOR.IST keeps ${bps / 100}% of the rent. The rest, and all of what you ask for taking things in, is yours.`;
