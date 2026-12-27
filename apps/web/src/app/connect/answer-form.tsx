'use client';
import { startTransition, useActionState } from 'react';
import { plain, primary } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { answerAi } from './actions';

export function AnswerForm({ id, name }: { id: string; name: string }) {
  const [state, run, pending] = useActionState<ActionResult, FormData>(answerAi, null);
  const answer = (value: 'yes' | 'no') => {
    const form = new FormData();
    form.set('id', id);
    form.set('answer', value);
    startTransition(() => run(form));
  };
  return (
    <div className="flex flex-col gap-3">
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-3 [overflow-wrap:anywhere]">
        <button type="button" disabled={pending} onClick={() => answer('yes')} className={primary}>
          Yes, connect {name}
        </button>
        <button type="button" disabled={pending} onClick={() => answer('no')} className={plain}>
          No
        </button>
      </div>
    </div>
  );
}
