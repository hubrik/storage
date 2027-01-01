import { listOwnLabelSheets, mayChangeOwnPlaces } from '@storage/api';
import { OFFICE_TZ } from '@storage/core';
import type { Metadata } from 'next';
import { requireCustomer } from '@/lib/auth';
import { LabelsForm } from '../forms';

export const metadata: Metadata = { title: 'Print labels' };

const when = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: OFFICE_TZ,
});

export default async function OwnLabelsPage() {
  const { supabase, profile } = await requireCustomer('/places/labels');
  const [sheets, on] = await Promise.all([
    listOwnLabelSheets(supabase, profile.id),
    mayChangeOwnPlaces(supabase, profile.id),
  ]);
  return (
    <>
      <h1 className="font-display text-3xl font-bold">Print labels</h1>
      <p className="mt-2 max-w-prose">
        Labels are extra: scan one in the app to see what is in a bin, or what a large thing is.
        Print them on sticker paper, or on plain paper and use clear tape. Then stick one on and
        scan it in the app.
      </p>
      {on ? (
        <section
          aria-label="New labels"
          className="mt-6 max-w-md rounded-xl border border-line bg-white p-4"
        >
          <LabelsForm />
        </section>
      ) : (
        <p className="mt-6">This is switched off for your account.</p>
      )}
      {sheets.length > 0 && (
        <section aria-labelledby="made" className="mt-8 max-w-2xl">
          <h2 id="made" className="font-display text-xl font-bold">
            Labels you made
          </h2>
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-white px-4">
            {sheets.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 py-3">
                <span className="mr-auto">
                  <span className="font-semibold">
                    {s.label_count} {s.label_count === 1 ? 'label' : 'labels'}
                  </span>
                  <span className="block text-sm text-muted">
                    {when.format(new Date(s.created_at))}
                  </span>
                </span>
                <a
                  href={`/places/labels/pdf?batch=${s.id}`}
                  className="flex min-h-11 items-center font-semibold underline"
                >
                  Print on Letter paper
                </a>
                <a
                  href={`/places/labels/pdf?batch=${s.id}&layout=thermal`}
                  className="flex min-h-11 items-center underline"
                >
                  Label printer, 2 inch
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted">
            Print each page once: two labels with the same code would point to the same thing.
          </p>
        </section>
      )}
    </>
  );
}
