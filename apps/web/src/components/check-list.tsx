'use client';
import { guessChoices, type Category, type SortGuess } from '@storage/api';
import Link from 'next/link';
import { startTransition, useState, useTransition } from 'react';
import { plain, primary } from './action-form';
import { CategorySelects } from './category-selects';
import { FormMessage, type ActionResult } from './form-message';

export type ToCheck = {
  id: string;
  name: string;
  href: string;
  /** Whose it is, for staff. */
  owner?: string | null;
  photo?: string;
  guesses: SortGuess[] | null;
};
type File = (id: string, category: string, kind: string | null) => Promise<ActionResult>;

/** Things the AI could not place, with its best guesses as buttons. One click files a thing. */
export function CheckList({
  things,
  categories,
  file,
}: {
  things: ToCheck[];
  categories: Category[];
  file: File;
}) {
  return (
    <ul className="mt-4 flex flex-col gap-3">
      {things.map((t) => (
        <li key={t.id} className="rounded-2xl border border-line bg-white p-4">
          <Check thing={t} categories={categories} file={file} />
        </li>
      ))}
    </ul>
  );
}

function Check({
  thing: t,
  categories,
  file,
}: {
  thing: ToCheck;
  categories: Category[];
  file: File;
}) {
  const guesses = guessChoices(t.guesses, categories);
  const [other, setOther] = useState(guesses.length === 0);
  const [pick, setPick] = useState({ category: '', kind: '' });
  const [error, setError] = useState<ActionResult>(null);
  const [busy, start] = useTransition();

  const save = (category: string, kind: string | null) =>
    start(async () => {
      const result = await file(t.id, category, kind);
      // When it worked, the thing is gone from the list the page now has.
      startTransition(() => setError(result?.ok ? null : result));
    });

  return (
    <div role="group" aria-label={t.name} className="flex flex-wrap gap-4 sm:flex-nowrap">
      {t.photo && (
        // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs
        <img src={t.photo} alt="" loading="lazy" className="size-24 rounded-xl object-cover" />
      )}
      <div className="min-w-0 flex-1">
        <Link href={t.href} className="font-semibold underline-offset-2 hover:underline">
          {t.name}
        </Link>
        {t.owner && <p className="text-sm text-muted">{t.owner}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {guesses.map((g) => (
            <button
              key={`${g.category} ${g.kind}`}
              type="button"
              disabled={busy}
              onClick={() => save(g.category, g.kind)}
              className={plain}
            >
              {g.label}
            </button>
          ))}
          {!other && (
            <button
              type="button"
              onClick={() => setOther(true)}
              className="min-h-11 px-2 font-semibold underline"
            >
              Something else
            </button>
          )}
        </div>
        {other && (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <CategorySelects categories={categories} {...pick} onChange={setPick} />
            <button
              type="button"
              disabled={busy || !pick.category}
              onClick={() => save(pick.category, pick.kind || null)}
              className={primary}
            >
              Save
            </button>
          </div>
        )}
        <FormMessage state={error} />
      </div>
    </div>
  );
}
