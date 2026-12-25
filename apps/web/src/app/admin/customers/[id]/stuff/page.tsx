import {
  listCustomerStuff,
  listSameWords,
  pageOfStuff,
  photoUrls,
  STUFF_SHOWS,
  stuffQuerySchema,
} from '@storage/api';
import { formatCents, STUFF_SORTS } from '@storage/core';
import Link from 'next/link';
import { StatusBadge } from '@/components/status-badge';
import { loadCustomer } from '../customer';

export const metadata = { title: 'Customer’s stuff' };

const control = 'min-h-11 rounded-lg border border-line-strong bg-white px-3 font-normal';

export default async function CustomerStuffPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, customer } = await loadCustomer((await params).id);
  const query = stuffQuerySchema.parse(await searchParams);
  const [things, sameWords] = await Promise.all([
    listCustomerStuff(supabase, customer.id),
    listSameWords(supabase),
  ]);
  const { rows, total, page, pages, close, counts } = pageOfStuff(things, query, sameWords);
  // The list is still useful when the pictures cannot be shown.
  const urls = await photoUrls(
    supabase,
    rows.flatMap((t) => t.photo ?? []),
    600,
  ).catch((): Record<string, string> => ({}));

  const base = `/admin/customers/${customer.id}/stuff`;
  const link = (change: Partial<typeof query>) => {
    const { q, show, sort, page: to } = { ...query, page: 1, ...change };
    return `${base}?${new URLSearchParams({ ...(q && { q }), show, sort, page: String(to) })}`;
  };

  return (
    <>
      <form role="search" className="flex flex-wrap items-end gap-3" action={base}>
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm font-semibold">
          Search their things
          <input
            type="search"
            name="q"
            defaultValue={query.q}
            placeholder="Name, brand, colour, bin, label code…"
            className={control}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Show
          <select name="show" defaultValue={query.show} className={control}>
            {STUFF_SHOWS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label} ({counts[s.key]})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Order
          <select name="sort" defaultValue={query.sort} className={control}>
            {STUFF_SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white">
          Search
        </button>
      </form>

      <p className="mt-4 text-sm text-muted" aria-live="polite">
        {total} {total === 1 ? 'thing' : 'things'}
        {close && ' with a similar spelling'}
        {query.q && (
          <>
            {' · '}
            <Link href={link({ q: '' })} className="underline">
              Clear search
            </Link>
          </>
        )}
        {counts.all > total && (
          <>
            {' · '}
            <Link href={link({ show: 'all' })} className="underline">
              Show everything ({counts.all})
            </Link>
          </>
        )}
      </p>

      {rows.length === 0 ? (
        <p className="mt-2 rounded-xl border border-line bg-white p-8 text-center text-muted">
          {things.length === 0 ? 'Nothing yet.' : 'Nothing matches.'}
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                {['Thing', 'Status', 'Where', 'Label'].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Price
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const url = t.photo && urls[t.photo];
                const about = [t.brand, t.model, t.size].filter(Boolean).join(' · ');
                return (
                  <tr key={t.id} className="border-b border-line last:border-0 hover:bg-paper">
                    <td className="px-3 py-2">
                      <Link
                        href={`/admin/inventory/${t.id}`}
                        prefetch={false}
                        className="group flex min-w-56 items-center gap-3"
                      >
                        {url ? (
                          // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs
                          <img
                            src={url}
                            alt=""
                            loading="lazy"
                            className="size-20 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <span className="flex size-20 shrink-0 items-center justify-center rounded-lg bg-paper text-xs text-muted">
                            No photo
                          </span>
                        )}
                        <span>
                          <span className="font-semibold underline-offset-2 group-hover:underline">
                            {t.name ?? 'Untitled item'}
                          </span>
                          {about && <span className="block text-muted">{about}</span>}
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="px-3 py-2">
                      {t.location_id ? (
                        <Link
                          href={`/admin/locations/${t.location_id}`}
                          prefetch={false}
                          className="underline underline-offset-2"
                        >
                          {t.location_name}
                          {t.parent_location_name && (
                            <span className="text-muted"> · {t.parent_location_name}</span>
                          )}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {t.label_code ??
                        (t.bin_label_code ? `${t.location_kind} ${t.bin_label_code}` : '—')}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {t.list_price != null ? (
                        formatCents(t.list_price)
                      ) : t.worth != null ? (
                        <span className="text-muted">about {formatCents(t.worth)}</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 && (
            <Link href={link({ page: page - 1 })} className="underline">
              Previous
            </Link>
          )}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link href={link({ page: page + 1 })} className="underline">
              Next
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
