import { listLabelBatches } from '@storage/api';
import { OFFICE_TZ } from '@storage/core';
import { requireTeam } from '@/lib/auth';
import { BatchForm } from './batch-form';

export const metadata = { title: 'Labels' };

const when = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: OFFICE_TZ,
});

export default async function LabelsPage() {
  const { supabase } = await requireTeam();
  const [batches, used] = await Promise.all([
    listLabelBatches(supabase),
    supabase
      .from('labels')
      .select('batch_id')
      .not('target_id', 'is', null)
      .not('batch_id', 'is', null),
  ]);
  const usedPerBatch = new Map<string, number>();
  for (const l of used.data ?? [])
    if (l.batch_id) usedPerBatch.set(l.batch_id, (usedPerBatch.get(l.batch_id) ?? 0) + 1);

  return (
    <>
      <h1 className="font-display text-3xl font-bold">Labels</h1>
      <p className="mt-1 max-w-2xl text-muted">
        Print blank QR labels in batches. A label is tied to a bin, locker, item or bag the first
        time the staff app scans it, or when you attach it under Locations. Each code opens a page
        on this site, so any phone camera can read it.
      </p>
      <section className="mt-6 rounded-xl border border-line bg-white p-4">
        <h2 className="font-display text-xl font-bold">New batch</h2>
        <div className="mt-3">
          <BatchForm />
        </div>
      </section>
      <section className="mt-8">
        <h2 className="font-display text-xl font-bold">Batches</h2>
        <ul className="mt-3 flex flex-col gap-2">
          {batches.map((b) => (
            <li
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-3 text-sm"
            >
              <span>
                <strong>{b.label_count} labels</strong> · {when.format(new Date(b.created_at))}
                {b.creator?.full_name && ` · ${b.creator.full_name}`} ·{' '}
                {usedPerBatch.get(b.id) ?? 0} in use
              </span>
              <span className="flex gap-3">
                <a
                  className="font-semibold underline"
                  href={`/admin/labels/pdf?batch=${b.id}&layout=thermal`}
                >
                  2-inch labels
                </a>
                <a className="underline" href={`/admin/labels/pdf?batch=${b.id}&layout=sheet`}>
                  Letter sheets
                </a>
              </span>
            </li>
          ))}
          {batches.length === 0 && <li className="text-muted">No batches yet.</li>}
        </ul>
      </section>
    </>
  );
}
