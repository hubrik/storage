import { listFeedback } from '@storage/api';
import { OFFICE_TZ } from '@storage/core';
import { requireTeam } from '@/lib/auth';
import { HandledButton } from './handled-button';

export const metadata = { title: 'Feedback' };

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-CA', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: OFFICE_TZ,
  });

export default async function FeedbackPage() {
  const { supabase } = await requireTeam();
  const rows = await listFeedback(supabase);
  const open = rows.filter((r) => !r.handled_at);
  const done = rows.filter((r) => r.handled_at);
  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <h1 className="font-display text-3xl font-bold">Feedback</h1>
      <p className="text-muted">
        What customers send from the app. Reply by email when they asked something.
      </p>
      {open.length === 0 && <p>Nothing new.</p>}
      <ul className="space-y-3">
        {open.map((r) => (
          <li key={r.id} className="space-y-2 rounded-xl border border-line bg-white p-4">
            <p className="whitespace-pre-line">{r.message}</p>
            <p className="text-sm text-muted">
              {r.customer?.full_name ?? 'Customer'} · {r.customer?.email} · {when(r.created_at)}
              {r.screen ? ` · from ${r.screen}` : ''}
              {r.app_version ? ` · app ${r.app_version}` : ''}
            </p>
            <HandledButton id={r.id} />
          </li>
        ))}
      </ul>
      {done.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">Handled ({done.length})</summary>
          <ul className="mt-3 space-y-2">
            {done.map((r) => (
              <li key={r.id} className="text-sm text-muted">
                {when(r.created_at)}: {r.message}
              </li>
            ))}
          </ul>
        </details>
      )}
    </main>
  );
}
