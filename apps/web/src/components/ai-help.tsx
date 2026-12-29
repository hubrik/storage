'use client';
// We ask before anything of theirs goes to an AI service, and they can change their answer.
import type { AiChoices } from '@storage/api';
import { AI_CHOICES, AI_HELP, type AiChoice } from '@storage/core';
import { useState, useTransition } from 'react';
import { answerAi } from '@/app/account/actions';
import { plain, primary } from './action-form';
import { FormMessage, type ActionResult } from './form-message';

function useAnswer() {
  const [error, setError] = useState<ActionResult>(null);
  const [busy, start] = useTransition();
  const answer = (choices: AiChoices) =>
    start(async () => {
      const result = await answerAi(choices);
      setError(result?.ok ? null : result);
    });
  return { busy, error, answer };
}

/** The question, until they answer it. After a no, one line that says so. */
export function AiQuestion({ allowed }: { allowed: boolean | null }) {
  const { busy, error, answer } = useAnswer();
  if (allowed) return null;
  if (allowed === false) return <p className="text-sm text-muted">{AI_HELP.offHere}</p>;
  return (
    <section
      aria-labelledby="ai-question"
      className="flex flex-col gap-3 rounded-2xl border border-green bg-green-tint p-5"
    >
      <h2 id="ai-question" className="font-display text-xl font-bold">
        {AI_HELP.title}
      </h2>
      <p>{AI_HELP.what}</p>
      <p>{AI_HELP.asked}</p>
      <p>{AI_HELP.always}</p>
      <p>{AI_HELP.privacy}</p>
      <p>{AI_HELP.later}</p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => answer({ suggest: true, auto: false })}
          className={primary}
        >
          {AI_HELP.onlyAsked}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => answer({ suggest: true, auto: true })}
          className={primary}
        >
          {AI_HELP.yes}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => answer({ suggest: false, auto: false })}
          className={plain}
        >
          {AI_HELP.no}
        </button>
      </div>
      <FormMessage state={error} />
    </section>
  );
}

/** On the account page: each choice on its own. */
export function AiSetting({ on }: { on: Record<AiChoice, boolean> }) {
  const { busy, error, answer } = useAnswer();
  return (
    <section
      aria-labelledby="ai-help"
      className="mt-6 flex flex-col items-start gap-3 rounded-xl border border-line bg-white p-4"
    >
      <h2 id="ai-help" className="font-display text-xl font-bold">
        AI help
      </h2>
      <p>
        Tick when we may send names and photos of your things to Anthropic, an AI service in the
        United States.
      </p>
      {AI_CHOICES.map(({ choice, label, detail }) => (
        <label key={choice} className="flex min-h-11 items-start gap-3">
          <input
            type="checkbox"
            checked={on[choice]}
            disabled={busy}
            onChange={(e) => answer({ [choice]: e.target.checked })}
            className="mt-0.5 size-5 shrink-0"
          />
          <span>
            <span className="font-semibold">{label}</span>
            <span className="block text-sm text-muted">{detail}</span>
          </span>
        </label>
      ))}
      <p className="text-sm text-muted">{AI_HELP.privacy}</p>
      <FormMessage state={error} />
    </section>
  );
}
