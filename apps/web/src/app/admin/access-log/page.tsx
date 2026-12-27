import { ACCESS_LOG_SHOWN, listAccessLog, type AccessEntry } from '@storage/api';
import { dateIn, formatDay, OFFICE_TZ, timeIn } from '@storage/core';
import Link from 'next/link';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';

export const metadata = { title: 'Access log' };

const WHAT: Record<AccessEntry['action'], string> = {
  customer_opened: 'Opened the details of',
  customer_found: 'Looked up by email',
  sites_changed: 'Changed the sites of',
  second_step_reset: 'Reset the second sign-in step of',
};

export default async function AccessLogPage({
  searchParams,
}: {
  searchParams: Promise<{ person?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const person = z.uuid().safeParse((await searchParams).person);
  const entries = await listAccessLog(supabase, person.data);

  return (
    <>
      <h1 className="font-display text-3xl font-bold">Access log</h1>
      <p className="mt-1 text-muted">
        Who on the team opened a customer’s details, and who changed someone’s access. Nobody can
        change or remove a line.
      </p>
      {person.success && (
        <p className="mt-3 text-sm">
          Only about {entries[0]?.subject ?? 'this person'}.{' '}
          <Link href="/admin/access-log" className="underline">
            Show everyone
          </Link>
        </p>
      )}
      {entries.length === 0 ? (
        <p className="mt-6 text-muted">Nothing yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Access log, newest first</caption>
            <thead className="text-muted">
              <tr>
                <th className="p-3">When</th>
                <th className="p-3">Who</th>
                <th className="p-3">What</th>
                <th className="p-3">About</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-line">
                  <td className="p-3 whitespace-nowrap">
                    {formatDay(dateIn(OFFICE_TZ, new Date(e.created_at)))},{' '}
                    {timeIn(OFFICE_TZ, e.created_at)}
                  </td>
                  <td className="p-3">{e.actor}</td>
                  <td className="p-3">
                    {WHAT[e.action]}
                    {e.note && <span className="block text-muted">{e.note}</span>}
                  </td>
                  <td className="p-3">
                    <Link href={`/admin/access-log?person=${e.subject_id}`} className="underline">
                      {e.subject}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {entries.length === ACCESS_LOG_SHOWN && (
        <p className="mt-2 text-sm text-muted">The newest {ACCESS_LOG_SHOWN} are shown.</p>
      )}
    </>
  );
}
