'use client';
import { useState } from 'react';
import { ActionForm, danger, plain } from '@/components/action-form';
import { cancelTheDelivery } from './actions';

export function CancelForm({ id, day, of }: { id: string; day: string; of?: string }) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`mt-6 ${plain}`}>
        Cancel this delivery
      </button>
    );
  return (
    <div className="mt-6 rounded-xl border border-line bg-white p-5">
      <ActionForm
        action={cancelTheDelivery}
        submit="Yes, cancel it"
        buttonClass={danger}
        extra={
          <button type="button" onClick={() => setSure(false)} className={plain}>
            Keep it
          </button>
        }
      >
        <input type="hidden" name="id" value={id} />
        {of && <input type="hidden" name="of" value={of} />}
        <p>
          <strong>Cancel the delivery on {day}?</strong> Everything stays stored, and there is no
          charge.
        </p>
      </ActionForm>
    </div>
  );
}
