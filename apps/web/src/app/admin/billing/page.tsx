import {
  listFailedStatements,
  listPayouts,
  listRecentAdjustments,
  listStatements,
  previousMonth,
  type AdminStatement,
  type StatementStatus,
} from '@storage/api';
import { dateIn, formatCents, OFFICE_TZ } from '@storage/core';
import Link from 'next/link';
import { requireTeam } from '@/lib/auth';
import { AdjustmentForm, ChargeNowForm, MakeStatementsForm, PayoutDecision } from './forms';

export const metadata = { title: 'Billing' };

const STATUS: Record<StatementStatus, { label: string; tone: string }> = {
  settled: { label: 'Nothing to charge', tone: 'bg-paper text-muted' },
  due: { label: 'Due', tone: 'bg-sale-tint text-sale' },
  processing: { label: 'Charging', tone: 'bg-sale-tint text-sale' },
  paid: { label: 'Paid', tone: 'bg-green-tint text-green-dark' },
  failed: { label: 'Failed', tone: 'bg-sale-tint text-danger' },
  carried_over: { label: 'Moved to next bill', tone: 'bg-paper text-muted' },
};

const monthLabel = (period: string) =>
  new Date(`${period}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

function lastMonths(n: number): string[] {
  const out: string[] = [];
  let p = previousMonth(dateIn(OFFICE_TZ));
  for (let i = 0; i < n; i++) {
    out.push(p);
    p = previousMonth(p);
  }
  return out;
}

function StatusBadge({ status }: { status: StatementStatus }) {
  const s = STATUS[status];
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.tone}`}>{s.label}</span>
  );
}

function StatementTable({ rows, caption }: { rows: AdminStatement[]; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-left text-muted">
          <tr>
            <th className="p-3">Customer</th>
            <th className="p-3">Month</th>
            <th className="p-3 text-right">Charges</th>
            <th className="p-3 text-right">Credit used</th>
            <th className="p-3 text-right">From earlier</th>
            <th className="p-3 text-right">Due</th>
            <th className="p-3">Status</th>
            <th className="p-3">Note</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className="border-t border-line">
              <td className="p-3 font-semibold">
                {s.customer?.full_name ?? s.customer?.email ?? 'Customer'}
              </td>
              <td className="p-3">{monthLabel(s.period)}</td>
              <td className="p-3 text-right">{formatCents(s.total_charges)}</td>
              <td className="p-3 text-right">{formatCents(s.credit_applied)}</td>
              <td className="p-3 text-right">{s.carried_in ? formatCents(s.carried_in) : ''}</td>
              <td className="p-3 text-right font-semibold">{formatCents(s.amount_due)}</td>
              <td className="p-3">
                <StatusBadge status={s.status} />
              </td>
              <td className="p-3 text-muted">
                {s.status === 'failed'
                  ? `${s.last_error ?? 'Failed'}${
                      s.next_attempt_at
                        ? `; next try ${new Date(s.next_attempt_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: OFFICE_TZ })}`
                        : '; no more tries'
                    }`
                  : s.status === 'paid' && s.paid_at
                    ? `Paid ${new Date(s.paid_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: OFFICE_TZ })}`
                    : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const { supabase, role } = await requireTeam();
  if (role !== 'admin') {
    return (
      <div>
        <h1 className="font-display text-3xl font-bold">Billing</h1>
        <p className="text-muted">Only admins see billing.</p>
      </div>
    );
  }
  const months = lastMonths(12);
  const { period: asked } = await searchParams;
  const period = asked && months.includes(asked) ? asked : months[0]!;

  const [statements, failed, payouts, adjustments, customers] = await Promise.all([
    listStatements(supabase, period),
    listFailedStatements(supabase),
    listPayouts(supabase),
    listRecentAdjustments(supabase),
    supabase
      .from('profiles')
      .select('id, full_name, email')
      .eq('role', 'customer')
      .order('full_name'),
  ]);
  const waiting = payouts.filter((p) => p.status === 'requested' || p.status === 'approved');
  const decided = payouts
    .filter((p) => p.status !== 'requested' && p.status !== 'approved')
    .slice(0, 10);
  const totals = statements.reduce(
    (t, s) => ({
      charges: t.charges + s.total_charges,
      credit: t.credit + s.credit_applied,
      due: t.due + s.amount_due,
    }),
    { charges: 0, credit: 0, due: 0 },
  );

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="font-display text-3xl font-bold">Billing</h1>
        <p className="text-muted">
          Monthly statements, failed card payments, adjustments and payouts. Credit from sales is
          used before a card is charged.
        </p>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="statements">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="statements" className="font-display text-xl font-bold">
            Statements for {monthLabel(period)}
          </h2>
          <form className="flex items-end gap-2" action="/admin/billing">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Month
              <select
                name="period"
                defaultValue={period}
                className="min-h-10 rounded-lg border border-line-strong bg-white px-2 text-sm"
              >
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold"
            >
              Show
            </button>
          </form>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <MakeStatementsForm period={period} label={monthLabel(period)} />
          <ChargeNowForm />
        </div>
        {statements.length === 0 ? (
          <p className="text-muted">No statements for this month yet.</p>
        ) : (
          <>
            <p className="text-sm text-muted">
              {statements.length} statements: charges {formatCents(totals.charges)}, credit used{' '}
              {formatCents(totals.credit)}, charged to cards {formatCents(totals.due)}.
            </p>
            <StatementTable rows={statements} caption={`Statements for ${monthLabel(period)}`} />
          </>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="failed">
        <h2 id="failed" className="font-display text-xl font-bold">
          Failed payments
        </h2>
        {failed.length === 0 ? (
          <p className="text-muted">None.</p>
        ) : (
          <StatementTable rows={failed} caption="Failed payments" />
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="payouts">
        <h2 id="payouts" className="font-display text-xl font-bold">
          Payouts
        </h2>
        {waiting.length === 0 ? (
          <p className="text-muted">No payout requests waiting.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {waiting.map((p) => {
              const who = p.customer?.full_name ?? p.customer?.email ?? 'Customer';
              return (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-4"
                >
                  <div>
                    <p className="font-semibold">
                      {who}: {formatCents(p.amount)}
                    </p>
                    <p className="text-sm text-muted">
                      Asked{' '}
                      {new Date(p.created_at).toLocaleDateString('en-CA', {
                        month: 'short',
                        day: 'numeric',
                        timeZone: OFFICE_TZ,
                      })}
                      {p.status === 'approved'
                        ? '. Approved; the transfer did not finish, approve again.'
                        : ''}
                    </p>
                  </div>
                  <PayoutDecision id={p.id} who={who} />
                </li>
              );
            })}
          </ul>
        )}
        {decided.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Recent decisions</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {decided.map((p) => (
                <li key={p.id}>
                  {p.customer?.full_name ?? p.customer?.email ?? 'Customer'}:{' '}
                  {formatCents(p.amount)}, {p.status}
                  {p.note ? ` (${p.note})` : ''}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="adjustments">
        <h2 id="adjustments" className="font-display text-xl font-bold">
          Adjustments
        </h2>
        <AdjustmentForm
          customers={(customers.data ?? []).map((c) => ({
            id: c.id,
            name: c.full_name ?? c.email ?? c.id,
          }))}
        />
        {adjustments.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm">
            {adjustments.map((a) => (
              <li key={a.id}>
                {a.customer?.full_name ?? a.customer?.email ?? 'Customer'}:{' '}
                {a.amount < 0 ? 'credit' : 'charge'} {formatCents(Math.abs(a.amount))},{' '}
                {a.description}
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-muted">
          Prices and the payout minimum are in{' '}
          <Link className="underline" href="/admin/settings">
            settings
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
