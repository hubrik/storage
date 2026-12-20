'use client';
import { useActionState, useState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { addAdjustment, approve, chargeNow, makeStatements, reject } from './actions';

const input = 'min-h-10 rounded-lg border border-line-strong bg-white px-2 text-sm';
const button =
  'min-h-10 rounded-lg bg-ink px-3 text-sm font-semibold text-white disabled:opacity-60';
const quiet =
  'min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold disabled:opacity-60';

export function MakeStatementsForm({ period, label }: { period: string; label: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(makeStatements, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="period" value={period} />
      <button type="submit" disabled={pending} className={button}>
        Make statements for {label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function ChargeNowForm() {
  const [state, action, pending] = useActionState<ActionResult, FormData>(chargeNow, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={pending} className={quiet}>
        Charge bills due now
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function AdjustmentForm({ customers }: { customers: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(addAdjustment, null);
  // A fresh id per adjustment, so a double submit posts once.
  const [id, setId] = useState(() => crypto.randomUUID());
  return (
    <form
      action={async (form) => {
        await action(form);
        setId(crypto.randomUUID());
      }}
      className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4"
    >
      <input type="hidden" name="adjustment_id" value={id} />
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Customer
        <select name="customer_id" required className={input} defaultValue="">
          <option value="" disabled>
            Pick a customer
          </option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-col gap-1 text-sm font-semibold">
        <legend>Type</legend>
        <div className="flex min-h-10 items-center gap-3 font-normal">
          <label className="flex items-center gap-1">
            <input type="radio" name="direction" value="credit" defaultChecked /> Credit
          </label>
          <label className="flex items-center gap-1">
            <input type="radio" name="direction" value="charge" /> Charge
          </label>
        </div>
      </fieldset>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Amount ($)
        <input
          name="amount"
          inputMode="decimal"
          required
          placeholder="5.00"
          className={`${input} w-28`}
        />
      </label>
      <label className="flex min-w-60 flex-1 flex-col gap-1 text-sm font-semibold">
        Reason
        <input
          name="reason"
          required
          maxLength={200}
          placeholder="Shown on the customer's bill"
          className={input}
        />
      </label>
      <button type="submit" disabled={pending} className={button}>
        Add adjustment
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function PayoutDecision({ id, who }: { id: string; who: string }) {
  const [approved, approveAction, approving] = useActionState<ActionResult, FormData>(
    approve,
    null,
  );
  const [rejected, rejectAction, rejecting] = useActionState<ActionResult, FormData>(reject, null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={approveAction}>
        <input type="hidden" name="payout_id" value={id} />
        <button
          type="submit"
          disabled={approving || rejecting}
          className={button}
          aria-label={`Approve payout to ${who}`}
        >
          Approve and pay
        </button>
      </form>
      <form action={rejectAction} className="flex items-center gap-2">
        <input type="hidden" name="payout_id" value={id} />
        <input
          name="note"
          placeholder="Reason (optional)"
          aria-label="Reason for rejecting"
          className={`${input} w-44`}
        />
        <button type="submit" disabled={approving || rejecting} className={quiet}>
          Reject
        </button>
      </form>
      <FormMessage state={approved ?? rejected} />
    </div>
  );
}
