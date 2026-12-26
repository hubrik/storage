'use client';
import { startHomePlan } from '@storage/api';
import { useState } from 'react';
import { ActionForm, danger, plain, primary } from '@/components/action-form';
import { FormMessage } from '@/components/form-message';
import { createClient } from '@/lib/supabase/client';
import { useStripePage } from '@/lib/use-stripe-page';
import { cancelPlan, keepPlan } from './actions';

/** To Stripe's page to pay, and back to the plan. */
export function StartPlanButton({ price }: { price: string }) {
  const { busy, error, open } = useStripePage();
  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => void open(() => startHomePlan(createClient()))}
        className={primary}
      >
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
