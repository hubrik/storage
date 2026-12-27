'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { plain, primary } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { closeSorting, sortStuffWithAi } from '../actions';

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;
const card = 'mt-6 flex flex-col items-start gap-3 rounded-2xl border border-line bg-white p-5';

/** Everything the AI sorted last, to keep or to take back in one go. */
export function LastSorting({
  id,
  things: sorted,
}: {
  id: string;
  things: { id: string; name: string; place: string }[];
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<ActionResult>(null);
  const [busy, start] = useTransition();
  const close = (undo: boolean) =>
    start(async () => {
      const result = await closeSorting(id, undo);
      setError(result?.ok ? null : result);
      setAsking(false);
    });
  return (
    <section aria-labelledby="sorted" className={card}>
      <h2 id="sorted" className="font-display text-xl font-bold">
        The AI sorted {things(sorted.length)}
      </h2>
      <details className="w-full">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold underline">
          See what went where
        </summary>
        <ul className="divide-y divide-line">
          {sorted.map((t) => (
            <li key={t.id} className="flex flex-wrap justify-between gap-x-4 py-2">
              <Link href={`/stuff/${t.id}`} className="underline-offset-2 hover:underline">
                {t.name}
              </Link>
              <span className="text-sm text-muted">{t.place}</span>
            </li>
          ))}
        </ul>
      </details>
      {asking ? (
        <>
          <p role="alert">
            {things(sorted.length)} will have no category again. What you chose yourself stays.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} onClick={() => close(true)} className={primary}>
              Yes, undo it
            </button>
            <button type="button" onClick={() => setAsking(false)} className={plain}>
              Leave it
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={() => close(false)} className={primary}>
            Looks good
          </button>
          <button type="button" onClick={() => setAsking(true)} className={plain}>
            Undo
          </button>
        </div>
      )}
      <FormMessage state={error} />
    </section>
  );
}

export function SortButton({ owner, count }: { owner: string; count: number }) {
  const [error, setError] = useState<ActionResult>(null);
  const [busy, start] = useTransition();
  return (
    <section className={card}>
      <p>
        {things(count)} {count === 1 ? 'has' : 'have'} no category. The AI can sort{' '}
        {count === 1 ? 'it' : 'them'} for you.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const result = await sortStuffWithAi(owner);
            setError(result?.ok ? null : result);
          })
        }
        className={primary}
      >
        Sort with AI
      </button>
      <p className="text-sm text-muted">
        Sends the names, and a photo when a name is not enough, to an AI service (Anthropic).
      </p>
      <FormMessage state={error} />
    </section>
  );
}
