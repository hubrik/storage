import {
  billMonth,
  cardLine,
  describeBill,
  describePlanPayment,
  describeStatement,
  getHostStorage,
  getMyBill,
  getMyCard,
  getMyHostMoney,
  getPayoutSummary,
  listAllStuff,
  listMyStatements,
  listPlanPayments,
  moneyDay,
  paymentDay,
  statementMonth,
  type BillPreview,
  type PayoutSummary,
  valuesOf,
} from '@storage/api';
import { formatCents, formatPrice } from '@storage/core';
import Link from 'next/link';
import { Suspense } from 'react';
import { CardButton } from '@/components/card-button';
import { HostEarnings, HostPayments } from '@/components/host-money';
import { RefreshSoon } from '@/components/refresh-soon';
import { ValueLines } from '@/components/value-lines';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose } from '@/lib/whose';
import { PayoutButton } from './payout-button';

const box = 'rounded-xl border border-line bg-white p-5';
const title = 'font-display text-xl font-bold';

/** This month's bill, the card it goes to, money from sales and past bills. The same as Money in the app. */
export default async function MoneyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/money');
  if (!customer) return null;
  const [{ card: cardCame, payouts: bankCame }, bill, card, payouts, past, plan, hosts, hosting] =
    await Promise.all([
      searchParams,
      getMyBill(supabase),
      getMyCard(supabase, profile.id),
      getPayoutSummary(supabase),
      listMyStatements(supabase, profile.id),
      listPlanPayments(supabase, profile.id),
      getHostStorage(supabase),
      getMyHostMoney(supabase),
    ]);
  const waiting = cardCame === 'saved' && !card;

  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-3xl font-bold">Money</h1>
      <div className="mt-6 flex flex-col gap-6">
        <Bill bill={bill} />
        <Suspense>
          <Worth />
        </Suspense>

        <section aria-labelledby="card" className={box}>
          <h2 id="card" className={title}>
            Card for your bill
          </h2>
          {waiting && <RefreshSoon />}
          {cardCame === 'saved' && (
            <p role="status" className="mt-2 text-green">
              {waiting
                ? 'Waiting for Stripe to tell us about your card. It shows here by itself.'
                : 'Your card is saved. A changed card can take a minute to show here.'}
            </p>
          )}
          <p className="mt-2">{cardLine(card)}</p>
          <CardButton from="money" change={!!card} />
        </section>

        <Sales
          payouts={payouts}
          back={bankCame === 'done' || bankCame === 'retry' ? bankCame : undefined}
        />

        <section aria-labelledby="past" className={box}>
          <h2 id="past" className={title}>
            Past bills
          </h2>
          {past.length === 0 ? (
            <p className="mt-2 text-muted">Your first bill comes on the first of next month.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {past.map((s) => {
                const { status, line } = describeStatement(s);
                return (
                  <li key={s.id} className="py-3">
                    <p className="flex justify-between gap-4 font-semibold">
                      <span>{statementMonth(s.period)}</span>
                      <span>{formatCents(s.amount_due)}</span>
                    </p>
                    <p className={s.status === 'failed' ? 'text-danger' : ''}>{status}</p>
                    <p className="text-sm text-muted">{line}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {hosts.payments.length > 0 && (
          <section aria-labelledby="hosts" className={box}>
            <h2 id="hosts" className={title}>
              Storage with a host
            </h2>
            <HostPayments payments={hosts.payments} />
            <Link href="/transfer/host" className="inline-flex min-h-11 items-center underline">
              What you store there
            </Link>
          </section>
        )}

        {hosting.payments.length > 0 && (
          <section aria-labelledby="hosting" className={box}>
            <h2 id="hosting" className={title}>
              What you earn as a host
            </h2>
            <p className="mt-2 text-muted">Stripe sends this to your bank account by itself.</p>
            <HostEarnings payments={hosting.payments} />
          </section>
        )}

        {plan.length > 0 && (
          <section aria-labelledby="plan" className={box}>
            <h2 id="plan" className={title}>
              Unlimited plan
            </h2>
            <ul className="mt-2 divide-y divide-line">
              {plan.map((p) => (
                <li key={p.id} className="py-3">
                  <p className="flex justify-between gap-4 font-semibold">
                    <span>{paymentDay(p.paid_at)}</span>
                    <span>{formatPrice(p.amount_cents, p.currency)}</span>
                  </p>
                  <p className="text-sm text-muted">{describePlanPayment(p)}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

/** What their things are worth. The bill does not wait for it, and shows without it too. */
async function Worth() {
  const { supabase, profile } = await requireSignedIn('/money');
  const values = await loadWhose(supabase, profile.id, undefined)
    .then(async ({ all }) => ({
      several: all.length > 1,
      of: valuesOf((await listAllStuff(supabase, all)).items),
    }))
    .catch(() => null);
  return (
    <section aria-labelledby="worth" className={box}>
      <h2 id="worth" className={title}>
        {values?.several ? 'What our things are worth' : 'What your things are worth'}
      </h2>
      {!values ? (
        <p className="mt-2 text-muted">Could not add it up now. Load the page again.</p>
      ) : values.of.things === 0 ? (
        <p className="mt-2 text-muted">Add your things, and their value shows here.</p>
      ) : (
        <ValueLines values={values.of} />
      )}
      <Link href="/insurance" className="inline-flex min-h-11 items-center font-semibold underline">
        Inventory for insurance
      </Link>
    </section>
  );
}

function Bill({ bill }: { bill: BillPreview }) {
  const { parts, covered, coverLine } = describeBill(bill);
  return (
    <section
      aria-labelledby="bill"
      className="rounded-xl bg-ink p-5 text-white dark:bg-white dark:text-ink"
    >
      <div className="flex flex-wrap justify-between gap-x-4 text-sm">
        <h2 id="bill">{billMonth(bill.month_start)} bill</h2>
        <p>{parts}</p>
      </div>
      <p className="mt-2">
        <span className="font-display text-4xl font-bold">{formatCents(bill.due)}</span> to pay
      </p>
      <div aria-hidden className="mt-3 h-2.5 overflow-hidden rounded-full bg-ink-soft dark:bg-line">
        <div
          className="h-full rounded-full bg-green-light dark:bg-green"
          style={{ width: `${covered}%` }}
        />
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-sm">
        <p className="font-semibold text-green-light dark:text-green">
          {bill.credit > 0 ? '−' : ''}
          {formatCents(bill.credit)} from sales
        </p>
        <p>{formatCents(bill.charges)} this month</p>
      </div>
      <p className="mt-2 text-sm">{coverLine}</p>
      {bill.intake > 0 && (
        <p className="mt-1 text-sm">
          Includes {formatCents(bill.intake)} for intake, pickups and deliveries
        </p>
      )}
    </section>
  );
}

function Sales({ payouts: p, back }: { payouts: PayoutSummary; back?: 'done' | 'retry' }) {
  return (
    <section aria-labelledby="sales" className={box}>
      <h2 id="sales" className={title}>
        Money from your sales
      </h2>
      <p className="mt-2 flex justify-between gap-4 font-semibold">
        <span>Ready to pay out</span>
        <span>{formatCents(p.payable)}</span>
      </p>
      {p.pending_credit > 0 && (
        <p className="mt-1 text-muted">
          {formatCents(p.pending_credit)} more from recent sales
          {p.next_available_at ? ` from ${moneyDay(p.next_available_at)}` : ''}, once buyers can no
          longer return them. It already counts toward your bill.
        </p>
      )}
      {p.owed > 0 && <p className="mt-1 text-muted">You owe {formatCents(p.owed)} on your bill.</p>}
      {p.open_request ? (
        <p className="mt-2">
          You asked for {formatCents(p.open_request.amount)} on{' '}
          {moneyDay(p.open_request.created_at)}. It is on its way.
        </p>
      ) : p.payable > 0 && p.payable >= p.minimum ? (
        <PayoutButton amount={formatCents(p.payable)} bankReady={p.bank_ready} back={back} />
      ) : (
        <p className="mt-2 text-muted">
          You can ask for a payout once {formatCents(p.minimum)} is ready.
        </p>
      )}
    </section>
  );
}
