'use client';
// Whose a thing or a bin is: from one person to the team, and back.
import { giveBlocked, giveDetail, giveLabel, type GoesTo } from '@storage/api';
import { useState } from 'react';
import { ActionForm, plain } from '@/components/action-form';
import type { ActionResult } from '@/components/form-message';
import { giveThingTo } from './actions';

const keyOf = (to: GoesTo) => `${to.owner_id} ${to.shared}`;

export function GiveThing({
  id,
  name,
  goesTo,
  userId,
  detail,
  action = giveThingTo,
}: {
  id: string;
  name: string;
  goesTo: GoesTo[];
  userId: string;
  /** What giving it means, and what does it, when it is not a thing. */
  detail?: string;
  action?: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
}) {
  const [chosen, setChosen] = useState<string>();
  const to = goesTo.find((g) => keyOf(g) === chosen);
  if (!to)
    return (
      <ul className="flex flex-col gap-3">
        {goesTo.map((g) => {
          const blocked = giveBlocked(g);
          return (
            <li key={keyOf(g)}>
              <button
                type="button"
                disabled={!!blocked}
                aria-describedby={blocked && `not ${keyOf(g)}`}
                onClick={() => setChosen(keyOf(g))}
                className={plain}
              >
                {giveLabel(g)}
              </button>
              {blocked && (
                <p id={`not ${keyOf(g)}`} className="mt-1 text-sm text-muted">
                  {blocked}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    );
  return (
    <ActionForm
      action={action}
      submit={to.whose === null ? 'Yes, make it mine' : 'Yes, give it'}
      extra={
        <button type="button" onClick={() => setChosen(undefined)} className={plain}>
          Keep it as it is
        </button>
      }
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="owner_id" value={to.owner_id} />
      <input type="hidden" name="shared" value={to.shared ? 'yes' : 'no'} />
      <p className="font-semibold">
        {to.whose === null ? `Make ${name} yours?` : `Give ${name} to ${to.whose}?`}
      </p>
      <p className="text-sm">{detail ?? giveDetail(to, userId)}</p>
    </ActionForm>
  );
}
