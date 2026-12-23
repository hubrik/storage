'use client';
import type { QuestionRow } from '@storage/api';
import { startTransition, useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { answer, remove } from './actions';

const area = 'rounded-lg border bg-white p-3 font-normal';

export function AnswerForm({ q }: { q: QuestionRow }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(answer, null);
  const [removed, removeAction, removing] = useActionState<ActionResult, FormData>(remove, null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(e.currentTarget, submitter);
        startTransition(() =>
          data.get('intent') === 'remove' ? removeAction(data) : action(data),
        );
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="id" value={q.id} />
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Question
        <textarea
          name="question"
          rows={2}
          maxLength={500}
          defaultValue={q.question}
          className={area}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Our answer
        <textarea
          name="answer"
          rows={3}
          maxLength={1000}
          defaultValue={q.answer ?? ''}
          className={area}
        />
      </label>
      <FormMessage state={state?.ok === false ? state : removed} />
      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          name="intent"
          value="answer"
          disabled={pending || removing}
          className="min-h-11 rounded-xl bg-ink px-4 font-semibold text-white disabled:opacity-60"
        >
          {q.answer ? 'Save changes' : 'Publish the answer'}
        </button>
        <button
          type="submit"
          name="intent"
          value="remove"
          disabled={pending || removing}
          className="min-h-11 rounded-xl border border-field bg-white px-4 font-semibold disabled:opacity-60"
        >
          Remove
        </button>
      </div>
    </form>
  );
}
