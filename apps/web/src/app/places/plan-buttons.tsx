'use client';
import { acceptAppTerms, startHomePlan } from '@storage/api';
import { useState } from 'react';
import { ActionForm, danger, plain, primary } from '@/components/action-form';
import { FormMessage } from '@/components/form-message';
import { createClient } from '@/lib/supabase/client';
import { useStripePage } from '@/lib/use-stripe-page';
import { cancelPlan, keepPlan } from './actions';

/** To Stripe's page to pay, and back to the plan. */
export function StartPlanButton({
  price,
  terms,
}: {
  price: string;
  /** The version of the terms that they still have to accept. */
  terms?: number;
}) {
  const { busy, error, open } = useStripePage();
  const [agreed, setAgreed] = useState(false);

  async function start() {
    const db = createClient();
    if (terms != null) {
      if (!agreed) throw new Error('Read the terms and tick the box first.');
      await acceptAppTerms(db, terms);
    }
    return startHomePlan(db);
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {terms != null && (
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="size-5 shrink-0"
          />
          <span>
            I am 19 or older, I have read the{' '}
            <a href="/app-terms" target="_blank" className="font-semibold underline">
              app and plan terms
            </a>{' '}
            and I accept them
          </span>
        </label>
      )}
      <button type="button" disabled={busy} onClick={() => void open(start)} className={primary}>
        {busy ? 'Opening Stripe…' : `Get Unlimited for ${price} a month`}
      </button>
      <FormMessage state={error ? { ok: false, message: error } : null} />
    </div>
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
