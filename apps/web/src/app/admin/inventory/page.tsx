import { categoryName, countToCheck, listCategories, listInventory } from '@storage/api';
import { ITEM_STATUSES, formatCents, itemStatusSchema } from '@storage/core';
import Link from 'next/link';
import { StatusBadge } from '@/components/status-badge';
import { requireTeam } from '@/lib/auth';

export const metadata = { title: 'Inventory' };

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; category?: string; page?: string }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireTeam();
  const status = itemStatusSchema.safeParse(params.status);
  const [categories, toCheck] = await Promise.all([
    listCategories(supabase),
    countToCheck(supabase),
  ]);
  const category = categories.find((c) => c.slug === params.category)?.slug;
  const { rows, total, page, pageSize } = await listInventory(supabase, {
    q: params.q,
    status: status.success ? status.data : undefined,
    category,
    page: params.page,
  });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (p: number) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (status.success) sp.set('status', status.data);
    if (category) sp.set('category', category);
    sp.set('page', String(p));
    return `/admin/inventory?${sp}`;
  };

  return (
    <>
      <h1 className="font-display text-3xl font-bold">Inventory</h1>
      {toCheck > 0 && (
        <Link
          href="/admin/inventory/check"
          className="mt-4 flex min-h-11 flex-wrap items-baseline gap-x-3 rounded-xl border border-sale bg-sale-tint p-4 hover:border-ink"
        >
          <span className="font-semibold underline">Check these</span>
          <span className="text-sm">
            The AI could not find a category for {toCheck} {toCheck === 1 ? 'thing' : 'things'}.
          </span>
        </Link>
      )}
      <form role="search" className="mt-4 flex flex-wrap items-end gap-3" action="/admin/inventory">
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm font-semibold">
          Search
          <input
            name="q"
            defaultValue={params.q}
            placeholder="Title, customer, bin, label code…"
            className="min-h-11 rounded-lg border border-line-strong bg-white px-3 font-normal"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Status
          <select
            name="status"
            defaultValue={status.success ? status.data : ''}
            className="min-h-11 rounded-lg border border-line-strong bg-white px-3 font-normal"
          >
            <option value="">Any</option>
            {ITEM_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace('_', ' ')}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Category
          <select
            name="category"
            defaultValue={category ?? ''}
            className="min-h-11 rounded-lg border border-line-strong bg-white px-3 font-normal"
          >
            <option value="">Any</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white">
          Search
        </button>
      </form>

      <p className="mt-4 text-sm text-muted" aria-live="polite">
        {total} {total === 1 ? 'item' : 'items'}
      </p>
      <div className="mt-2 overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">
                Item
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Category
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Customer
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Status
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Where
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Label
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Price
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0 hover:bg-paper">
                <td className="px-3 py-2">
                  <Link
                    href={`/admin/inventory/${r.id}`}
                    className="font-semibold underline-offset-2 hover:underline"
                  >
                    {r.title ?? 'Untitled item'}
                  </Link>
                  {r.size_category && <span className="ml-2 text-muted">{r.size_category}</span>}
                </td>
                <td className="px-3 py-2">{categoryName(categories, r.category, r.kind) ?? '—'}</td>
                <td className="px-3 py-2">{r.owner_name ?? r.owner_email}</td>
                <td className="px-3 py-2">{r.status && <StatusBadge status={r.status} />}</td>
                <td className="px-3 py-2">
                  {r.location_id ? (
                    <Link
                      href={`/admin/locations/${r.location_id}`}
                      className="underline underline-offset-2"
                    >
                      {r.location_name}
                      {r.parent_location_name && (
                        <span className="text-muted"> · {r.parent_location_name}</span>
                      )}
                    </Link>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-2 font-mono text-xs">
                  {r.label_code ??
                    (r.bin_label_code ? `${r.location_kind} ${r.bin_label_code}` : '—')}
                </td>
                <td className="px-3 py-2 text-right">
                  {r.list_price != null ? formatCents(r.list_price) : ''}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted">
                  No items match.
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
