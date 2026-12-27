'use client';
import { useState } from 'react';
import { ActionForm, danger, plain } from '@/components/action-form';
import { cancelADelivery } from './actions';

export function CancelDelivery({ id, customer }: { id: string; customer: string }) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button
        type="button"
        onClick={() => setSure(true)}
        className="min-h-10 self-start text-sm font-semibold underline"
      >
        Cancel this delivery
      </button>
    );
  return (
    <ActionForm
      action={cancelADelivery}
      submit="Yes, cancel it"
      buttonClass={danger}
      extra={
        <button type="button" onClick={() => setSure(false)} className={plain}>
          Keep it
        </button>
      }
    >
      <input type="hidden" name="id" value={id} />
      <p className="text-sm">
        <strong>Cancel the delivery to {customer}?</strong> Everything stays stored, there is no
        charge, and they get a message.
      </p>
    </ActionForm>
  );
}
