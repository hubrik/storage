import { listThingsToList, missingForShop, shopPhotos } from '@storage/api';
import { formatCents } from '@storage/core';
import Link from 'next/link';
import { requireTeam } from '@/lib/auth';

export const metadata = { title: 'Ready to list' };

export default async function ToListPage() {
  const { supabase } = await requireTeam();
  const things = await listThingsToList(supabase);
  const covers = things.map((t) => shopPhotos(t.photos)[0]?.storage_path);
  const paths = covers.filter((p) => p !== undefined);
  const signed = paths.length
    ? await supabase.storage.from('item-photos').createSignedUrls(paths, 600)
    : { data: [] };
  const urls = new Map(signed.data?.map((s) => [s.path, s.signedUrl]));
  return (
    <>
      <h1 className="font-display text-3xl font-bold">Ready to list</h1>
      <p className="mt-1 text-muted">
        Their owners want to sell these. Check each one, then put it in the shop.
      </p>
      {things.length === 0 ? (
        <p className="mt-6">Nothing is waiting. New things come here when an owner sells one.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {things.map((t, i) => {
            const missing = missingForShop(t);
            const url = urls.get(covers[i] ?? '');
            return (
              <li key={t.id}>
                <Link
                  href={`/admin/to-list/${t.id}`}
                  className="flex items-center gap-4 rounded-xl border border-line bg-white p-3"
                >
                  {url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL
                    <img src={url} alt="" className="size-20 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <span className="flex size-20 shrink-0 items-center justify-center rounded-lg bg-line text-center text-xs text-muted">
                      No photo
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block font-semibold">
                      {t.title ?? 'No name yet'}
                      {t.list_price != null && ` · ${formatCents(t.list_price)}`}
                    </span>
                    <span className="block text-sm text-muted">
                      {t.location ? `On ${t.location.name}` : 'No location'}
                    </span>
                    <span className="block text-sm">
                      {missing.length ? `Needs ${missing.join(', ')}` : 'Everything is filled in'}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
