'use client';
import { useRef, useState } from 'react';
import { ActionForm, danger, Field, plain } from '@/components/action-form';
import type { ActionResult } from '@/components/form-message';
import { letGo, payBack, tryAgain } from './actions';

export function TryAgainForm({ id }: { id: string }) {
  return (
    <ActionForm action={tryAgain} submit="Try again" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}

function Opens({
  label,
  back,
  children,
}: {
  label: string;
  back: string;
  children: (close: React.ReactNode) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`self-start ${plain}`}>
        {label}
      </button>
    );
  return children(
    <button type="button" onClick={() => setOpen(false)} className={plain}>
      {back}
    </button>,
  );
}

export function LetGoForm({ id, amount }: { id: string; amount: string }) {
  return (
    <Opens label="Let it go" back="Keep asking">
      {(close) => (
        <ActionForm action={letGo} submit="Yes, let it go" buttonClass={danger} extra={close}>
          <input type="hidden" name="id" value={id} />
          <p className="text-sm">
            Nobody pays the {amount} any more, and the host does not get their part.
          </p>
        </ActionForm>
      )}
    </Opens>
  );
}

export function PayBackForm({ id, left }: { id: string; left: string }) {
  // One id for this form, so that a second try after a lost answer does not pay back twice.
  const refund = useRef<string>(undefined);
  const send = (prev: ActionResult, form: FormData) => {
    refund.current ??= crypto.randomUUID();
    form.set('refund', refund.current);
    return payBack(prev, form);
  };
  return (
    <Opens label="Pay back" back="Never mind">
      {(close) => (
        <ActionForm action={send} submit="Pay it back" buttonClass={danger} extra={close}>
          <input type="hidden" name="id" value={id} />
          <p className="text-sm">
            It goes back to the customer’s card. The host’s part of it comes from the host, ours
            from us.
          </p>
          <Field
            label="How much ($)"
            name="amount"
            inputMode="decimal"
            defaultValue={left}
            required
          />
          <Field label="Why (both of them read it)" name="reason" maxLength={500} required />
        </ActionForm>
      )}
    </Opens>
  );
}
