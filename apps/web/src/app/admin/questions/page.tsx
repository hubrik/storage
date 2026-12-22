import { listQuestions, type QuestionRow } from '@storage/api';
import { OFFICE_TZ } from '@storage/core';
import Link from 'next/link';
import { requireTeam } from '@/lib/auth';
import { AnswerForm } from './forms';

export const metadata = { title: 'Questions' };

const when = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: OFFICE_TZ,
});

function Question({ q }: { q: QuestionRow }) {
  return (
    <>
      <p className="font-semibold">
        <Link href={`/admin/inventory/${q.item.id}`} className="underline">
          {q.item.title ?? 'Untitled item'}
        </Link>
        {!(q.item.status === 'for_sale' && q.item.listed_at) && (
          <span className="ml-2 text-sm text-sale">No longer in the shop</span>
        )}
      </p>
      <p className="mb-3 text-sm text-muted">
        Asked {when.format(new Date(q.created_at))}
        {!q.answered_at &&
          (q.asker_email ? ' · we email them the answer' : ' · they did not leave an email')}
      </p>
      {q.item.description && !q.answered_at && (
        <p className="mb-3 whitespace-pre-line text-sm">{q.item.description}</p>
      )}
      <AnswerForm q={q} />
    </>
  );
}

export default async function QuestionsPage() {
  const { supabase } = await requireTeam();
  const rows = await listQuestions(supabase);
  const open = rows.filter((q) => !q.answered_at);
  const answered = rows.filter((q) => q.answered_at);
  return (
    <div className="max-w-3xl">
      <h1 className="font-display text-3xl font-bold">Questions</h1>
      <p className="mt-1 text-muted">
        From people in the shop. The question and your answer show on the thing&apos;s page, so take
        out names, phone numbers and anything about its owner.
      </p>
      {open.length === 0 && <p className="mt-6">No questions are waiting.</p>}
      <ul className="mt-6 space-y-4">
        {open.map((q) => (
          <li key={q.id} className="rounded-xl border border-line bg-white p-4">
            <Question q={q} />
          </li>
        ))}
      </ul>
      {answered.length > 0 && (
        <section aria-labelledby="answered" className="mt-10">
          <h2 id="answered" className="font-display text-xl font-bold">
            Answered
          </h2>
          <ul className="mt-3 space-y-3">
            {answered.map((q) => (
              <li key={q.id} className="rounded-xl border border-line bg-white p-4">
                <details>
                  <summary className="min-h-11 cursor-pointer py-2">
                    <strong>{q.item.title ?? 'Untitled item'}:</strong> {q.question}
                  </summary>
                  <div className="mt-3">
                    <Question q={q} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
