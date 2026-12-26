// How a customer's bill and card are described to them, the same in the app and on the website.
import { formatCents, formatPrice, OFFICE_TZ } from '@storage/core';
import type { Card, Statement, StatementStatus } from './billing';
import type { BillPreview } from './customer';
import type { PlanPayment } from './home-plan';

/** "December", for the month a moment is in. */
export const billMonth = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { month: 'long', timeZone: OFFICE_TZ });

/** "December 2026", for the month a past bill is about. */
export const statementMonth = (period: string) =>
  new Date(`${period}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** "January 8", for when something about money happens. */
export const moneyDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: OFFICE_TZ });

/** This month's bill in words: what is paid for, and how much of it sales cover. */
export function describeBill(bill: BillPreview): {
  parts: string;
  /** Of the bill, 0 to 100. */
  covered: number;
  coverLine: string;
} {
  const parts: string[] = [];
  if (bill.bins)
    parts.push(`${bill.bins} ${bill.bins === 1 ? 'bin' : 'bins'} × ${formatCents(bill.bin_price)}`);
  if (bill.oversized_spots)
    parts.push(`${bill.oversized_spots} oversized × ${formatCents(bill.oversized_price)}`);
  if (bill.shelf_things)
    parts.push(`${bill.shelf_things} on a shelf × ${formatCents(bill.shelf_price)}`);
  const covered =
    bill.charges > 0
      ? Math.min(100, Math.round((bill.credit / bill.charges) * 100))
      : bill.credit > 0
        ? 100
        : 0;
  const coverLine =
    bill.left_over > 0
      ? `Your sales cover the whole bill. ${formatCents(bill.left_over)} extra is yours.`
      : bill.credit > 0
        ? `Your sales cover ${covered}% of this month. Sell more to pay less.`
        : 'Put things up for sale and your share comes off this bill.';
  return { parts: parts.join(' + '), covered, coverLine };
}

const STATEMENT_STATUS: Record<StatementStatus, string> = {
  settled: 'Nothing to pay',
  due: 'Being charged',
  processing: 'Being charged',
  paid: 'Paid',
  failed: 'Card payment failed',
  carried_over: 'Moved to the next bill',
};

/** How a past bill stands, and what it was made up of. */
export function describeStatement(s: Statement): { status: string; line: string } {
  const parts = [`Storage ${formatCents(s.storage)}`];
  if (s.intake) parts.push(`intake, pickups and deliveries ${formatCents(s.intake)}`);
  if (s.tax) parts.push(`tax ${formatCents(s.tax)}`);
  if (s.adjustments)
    parts.push(`${s.adjustments < 0 ? 'credit' : 'other'} ${formatCents(Math.abs(s.adjustments))}`);
  if (s.carried_in) parts.push(`unpaid before ${formatCents(s.carried_in)}`);
  if (s.credit_applied) parts.push(`paid by your sales ${formatCents(s.credit_applied)}`);
  const again =
    s.status === 'failed' && s.next_attempt_at
      ? `. We try again on ${moneyDay(s.next_attempt_at)}.`
      : '';
  return { status: `${STATEMENT_STATUS[s.status]}${again}`, line: parts.join(', ') };
}

/** "December 26, 2026", for a payment of any year. */
export const paymentDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: OFFICE_TZ,
  });

/** How a payment for the Unlimited plan stands. */
export function describePlanPayment(p: PlanPayment): string {
  if (p.dispute === 'open') return 'Your bank is looking into it';
  if (p.dispute === 'lost' || p.refunded_cents >= p.amount_cents) return 'Paid back to you';
  if (p.refunded_cents > 0)
    return `Paid. ${formatPrice(p.refunded_cents, p.currency)} paid back to you.`;
  return 'Paid';
}

/** Which card the bill goes to, or what happens without one. */
export const cardLine = (card: Card) =>
  card
    ? `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)} ending ${card.last4}. Your monthly bill is charged here after your sales credit is used.`
    : 'No card yet. On the first of each month, what your sales do not cover is charged to your card.';
