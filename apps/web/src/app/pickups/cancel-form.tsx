'use client';
import { useState } from 'react';
import { ActionForm, danger, plain } from '@/components/action-form';
import { cancelThePickup } from './actions';

export function CancelForm({
  id,
  what,
  from,
  day,
  of,
}: {
  id: string;
  what: 'pickup' | 'drop-off';
  /** The page this is on, to come back to. */
  from: 'pickup' | 'drop-off';
  day: string;
  of?: string;
}) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`mt-6 ${plain}`}>
        Cancel this {what}
      </button>
    );
  return (
    <div className="mt-6 rounded-xl border border-line bg-white p-5">
      <ActionForm
        action={cancelThePickup}
        submit="Yes, cancel it"
        buttonClass={danger}
        extra={
          <button type="button" onClick={() => setSure(false)} className={plain}>
            Keep it
          </button>
        }
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="what" value={what} />
        <input type="hidden" name="from" value={from} />
        {of && <input type="hidden" name="of" value={of} />}
        <p>
          <strong>
            Cancel the {what} on {day}?
          </strong>{' '}
          We keep your list, so you can book another day.
        </p>
      </ActionForm>
    </div>
  );
}
