'use client';
// Deletes a thing, after asking. Only for what is at home or not picked up yet (`canDelete`).
import type { askToDelete } from '@storage/api';
import { useState } from 'react';
import { ActionForm, danger, plain } from '@/components/action-form';
import { deleteThing } from './actions';

export function DeleteThing({
  id,
  of,
  ask,
}: {
  id: string;
  /** Whose list to go back to. */
  of?: string;
  ask: ReturnType<typeof askToDelete>;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" onClick={() => setAsking(true)} className={`self-start ${plain}`}>
        Delete it
      </button>
    );
  return (
    <div
      role="group"
      aria-label={ask.question}
      className="rounded-xl border border-line bg-white p-5"
    >
      <ActionForm
        action={deleteThing}
        submit={ask.yes}
        buttonClass={danger}
        extra={
          <button type="button" autoFocus onClick={() => setAsking(false)} className={plain}>
            Keep it
          </button>
        }
      >
        <input type="hidden" name="id" value={id} />
        {of && <input type="hidden" name="of" value={of} />}
        <p className="font-semibold">{ask.question}</p>
        <p className="text-sm">{ask.detail}</p>
      </ActionForm>
    </div>
  );
}
