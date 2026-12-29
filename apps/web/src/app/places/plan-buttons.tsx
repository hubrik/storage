'use client';
import { acceptAppTerms, startHomePlan } from '@storage/api';
import Link from 'next/link';
import { useState } from 'react';
import { ActionForm, danger, plain, primary } from '@/components/action-form';
import { FormMessage } from '@/components/form-message';
import { createClient } from '@/lib/supabase/client';
import { useStripePage } from '@/lib/use-stripe-page';
import { cancelPlan, keepPlan } from './actions';

/** Their order to check, then Stripe's page to pay, and back to the plan. */
export function StartPlanButton({
  price,
  order,
  terms,
  children,
}: {
  price: string;
  order: { label: string; text: string }[];
  /** The version of the terms that is shown. */
  terms: number;
  /** The terms themselves. */
  children: React.ReactNode;
}) {
  const { busy, error, open } = useStripePage();
  const [checking, setChecking] = useState(false);
  const [bc, setBc] = useState(false);
  const [agreed, setAgreed] = useState(false);

  async function start() {
    if (!bc) throw new Error('For now Unlimited is only for people who live in British Columbia.');
    if (!agreed) throw new Error('Read the terms and tick the box first.');
    const db = createClient();
    await acceptAppTerms(db, terms, bc);
    return startHomePlan(db);
  }

  if (!checking)
    return (
      <button type="button" onClick={() => setChecking(true)} className={`self-start ${primary}`}>
        Get Unlimited for {price} a month
      </button>
    );
  return (
    <section aria-labelledby="order" className="flex flex-col items-start gap-3">
      <h3 id="order" className="font-display text-lg font-bold">
        Check your order
      </h3>
      <dl className="flex flex-col gap-3">
        {order.map(({ label, text }) => (
          <div key={label}>
            <dt className="font-semibold">{label}</dt>
            <dd className="[overflow-wrap:anywhere]">{text}</dd>
          </div>
        ))}
      </dl>
      <p>
        We email you this order with the terms. Something wrong with your name or email?{' '}
        <Link href="/account" className="font-semibold underline">
          Change your details
        </Link>{' '}
        first.
      </p>
      <details className="w-full rounded-xl border border-line p-3">
        <summary className="min-h-8 cursor-pointer font-semibold">
          Read the app and plan terms
        </summary>
        <div className="mt-2 flex flex-col gap-3">{children}</div>
      </details>
      <a href="/app-terms" target="_blank" className="font-semibold underline">
        Open the terms to save or print
      </a>
      <a href="/privacy" target="_blank" className="font-semibold underline">
        Privacy policy
      </a>
      <Tick on={bc} onChange={setBc}>
        I live in British Columbia
      </Tick>
      <Tick on={agreed} onChange={setAgreed}>
        I have read the app and plan terms and I accept them
      </Tick>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => void open(start)} className={primary}>
          {busy ? 'Opening Stripe…' : `Subscribe for ${price} a month`}
        </button>
        <button type="button" disabled={busy} onClick={() => setChecking(false)} className={plain}>
          No thanks
        </button>
      </div>
      <FormMessage state={error ? { ok: false, message: error } : null} />
    </section>
  );
}

function Tick({
  on,
  onChange,
  children,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0"
      />
      <span>{children}</span>
    </label>
  );
}

export function CancelPlanForm({ ends }: { ends: string }) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`self-start ${plain}`}>
        Cancel the plan
      </button>
    );
  return (
    <ActionForm
      action={cancelPlan}
      submit="Yes, cancel it"
      buttonClass={danger}
      extra={
        <button type="button" onClick={() => setSure(false)} className={plain}>
          Keep the plan
        </button>
      }
    >
      <p>{ends} Everything on your list stays, and you can still move and change it.</p>
    </ActionForm>
  );
}

export function KeepPlanForm() {
  return (
    <ActionForm action={keepPlan} submit="Keep the plan after all">
      {null}
    </ActionForm>
  );
}
