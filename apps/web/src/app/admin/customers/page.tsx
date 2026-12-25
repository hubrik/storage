import { listCustomers } from '@storage/api';
import Link from 'next/link';
import { requireTeam } from '@/lib/auth';

export const metadata = { title: 'Customers' };

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const params = await searchParams;
  const { supabase, role } = await requireTeam();
  const { rows, total, page, pageSize } = await listCustomers(supabase, params);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (p: number) =>
    `/admin/customers?${new URLSearchParams({ ...(params.q ? { q: params.q } : {}), page: String(p) })}`;

  return (
    <>
      <h1 className="font-display text-3xl font-bold">Customers</h1>
      <p className="mt-1 text-muted">
        Pick a name to see their details, things and pickups.{' '}
        {role !== 'admin' && 'These are the customers of the sites you work at.'}
      </p>
      <form role="search" className="mt-4 flex flex-wrap items-end gap-3" action="/admin/customers">
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm font-semibold">
          Search
          <input
            name="q"
            defaultValue={params.q}
            placeholder="Name, email or phone"
            className="min-h-11 rounded-lg border border-line-strong bg-white px-3 font-normal"
          />
        </label>
        <button type="submit" className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white">
          Search
        </button>
      </form>

      <p className="mt-4 text-sm text-muted" aria-live="polite">
        {total} {total === 1 ? 'customer' : 'customers'}
      </p>
      <div className="mt-2 overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Customers</caption>
          <thead className="text-muted">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Email</th>
              <th className="p-3">Phone</th>
              <th className="p-3 text-right">Things here</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-t border-line hover:bg-paper">
                <td className="p-3">
                  <Link href={`/admin/customers/${c.id}`} className="font-semibold underline">
                    {c.full_name ?? 'No name yet'}
                  </Link>
                </td>
                <td className="p-3">{c.email}</td>
                <td className="p-3">{c.phone}</td>
                <td className="p-3 text-right">{c.things}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-muted">
                  No customers match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 && (
            <Link href={link(page - 1)} className="underline">
              Previous
            </Link>
          )}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link href={link(page + 1)} className="underline">
              Next
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
