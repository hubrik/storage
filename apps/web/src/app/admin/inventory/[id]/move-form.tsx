'use client';
import type { MoveTarget } from '@storage/api';
import { formatCents, TEAM_PLACE } from '@storage/core';
import { useActionState, useState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { moveThing } from './actions';

type Props = {
  id: string;
  /** Where it is now. */
  from: string;
  targets: MoveTarget[];
  /** Without its own label a thing cannot go on a shelf or spot until it gets one. */
  hasLabel: boolean;
  /** Cents a month for a thing on a shelf. */
  shelfPrice: number;
};

/** Records a move. For a thing that somebody has carried, or is about to carry, to its new place. */
export function MoveForm({ id, from, targets, hasLabel, shelfPrice }: Props) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [state, action, pending] = useActionState<ActionResult, FormData>(async (prev, form) => {
    const result = await moveThing(prev, form);
    if (result?.ok) {
      setOpen(false);
      setTo('');
    }
    return result;
  }, null);

  if (!open)
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white"
        >
          Move
        </button>
        {state?.ok && <FormMessage state={state} />}
      </div>
    );

  const target = targets.find((t) => t.id === to);
  const groups = Map.groupBy(targets, (t) => t.within);
  return (
    <form
      action={action}
      aria-label="Move"
      className="mt-4 flex max-w-md flex-col gap-3 rounded-xl border border-line bg-white p-4"
    >
      <input type="hidden" name="id" value={id} />
      {targets.length === 0 ? (
        <p className="text-sm">There is no other place it can go. Every other one is in use.</p>
      ) : (
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Move from {from} to
          <select
            name="to"
            required
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="min-h-11 rounded-lg border border-line-strong px-3 font-normal"
          >
            <option value="">Choose a bin, locker or spot</option>
            {[...groups].map(([within, places]) => (
              <optgroup key={within} label={within}>
                {places.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.kind === 'shelf' ? ' (in the locker itself)' : t.empty ? ' (empty)' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      {target?.empty && (
        <p className="text-sm text-muted">
          {target.name} is empty, so its owner starts paying for it.
        </p>
      )}
      {target?.kind === 'shelf' && (
        <p className="text-sm text-muted">
          In a locker by itself it costs its owner {formatCents(shelfPrice)} a month. The front pick
          locker is free.
        </p>
      )}
      {target && target.kind !== 'bin' && !hasLabel && (
        <label className="flex flex-col gap-1 text-sm font-semibold">
          New label for the thing
          <span className="font-normal text-muted">
            In a {TEAM_PLACE[target.kind]} it needs its own. Stick on an unused label and type the
            code under the QR code.
          </span>
          <input
            name="label"
            required
            autoComplete="off"
            className="min-h-11 rounded-lg border border-line-strong px-3 font-mono font-normal uppercase"
          />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {targets.length > 0 && (
          <button
            type="submit"
            disabled={pending}
            className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white disabled:opacity-60"
          >
            {pending ? 'Moving…' : 'Move it'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="min-h-11 rounded-lg border border-line-strong px-4 font-semibold"
        >
          Cancel
        </button>
      </div>
      {!state?.ok && <FormMessage state={state} />}
    </form>
  );
}
