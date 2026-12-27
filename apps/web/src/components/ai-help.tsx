'use client';
// We ask before anything of theirs goes to an AI service, and they can change their answer.
import { AI_HELP } from '@storage/core';
import { useState, useTransition } from 'react';
import { answerAi } from '@/app/account/actions';
import { plain, primary } from './action-form';
import { FormMessage, type ActionResult } from './form-message';

function useAnswer() {
  const [error, setError] = useState<ActionResult>(null);
  const [busy, start] = useTransition();
  const answer = (yes: boolean) =>
    start(async () => {
      const result = await answerAi(yes);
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
      <p>{AI_HELP.privacy}</p>
      <p>{AI_HELP.later}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => answer(true)} className={primary}>
          {AI_HELP.yes}
        </button>
        <button type="button" disabled={busy} onClick={() => answer(false)} className={plain}>
          {AI_HELP.no}
        </button>
      </div>
      <FormMessage state={error} />
    </section>
  );
}

/** On the account page: how it stands, and the other way around. */
export function AiSetting({ allowed }: { allowed: boolean | null }) {
  const { busy, error, answer } = useAnswer();
  return (
    <section
      aria-labelledby="ai-help"
      className="mt-6 flex flex-col items-start gap-3 rounded-xl border border-line bg-white p-4"
    >
      <h2 id="ai-help" className="font-display text-xl font-bold">
        AI help
      </h2>
      <p>{allowed ? AI_HELP.on : allowed === false ? AI_HELP.off : AI_HELP.notAsked}</p>
      {!allowed && <p className="text-sm text-muted">{AI_HELP.what}</p>}
      <p className="text-sm text-muted">{AI_HELP.privacy}</p>
      <button type="button" disabled={busy} onClick={() => answer(!allowed)} className={plain}>
        {allowed ? AI_HELP.turnOff : AI_HELP.turnOn}
      </button>
      <FormMessage state={error} />
    </section>
  );
}
