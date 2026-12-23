import {
  listingPhotoUrl,
  listingTask,
  listListings,
  listLocations,
  siteOf,
  type ListingRow,
} from '@storage/api';
import { conditionText, formatCents } from '@storage/core';
import { env } from '@/lib/env';
import { requireTeam } from '@/lib/auth';
import { CopyButton, DoneButton, FacebookSaleForm, PostedForm, RetryButton } from './forms';

export const metadata = { title: 'Listings' };

const CHANNEL = { ebay: 'eBay', facebook: 'Facebook' } as const;

function title(l: ListingRow) {
  return l.item?.title ?? 'Untitled';
}

function Photos({ l }: { l: ListingRow }) {
  const photos = (l.item?.item_photos ?? []).filter((p) => p.published_at);
  if (photos.length === 0) return <span className="text-sm text-muted">No listing photo yet</span>;
  return (
    <span className="flex flex-wrap gap-2">
      {photos.map((p, i) => (
        <a
          key={p.storage_path}
          href={listingPhotoUrl(env.NEXT_PUBLIC_SUPABASE_URL, p.storage_path)}
          download
          className="text-sm font-semibold text-green underline"
        >
          Photo {i + 1}
        </a>
      ))}
    </span>
  );
}

function Section({
  title,
  children,
  empty,
}: {
  title: string;
  children: React.ReactNode[];
  empty: string;
}) {
  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      {children.length === 0 ? (
        <p className="text-muted">{empty}</p>
      ) : (
        <ul className="space-y-3">{children}</ul>
      )}
    </section>
  );
}

export default async function ListingsPage() {
  const { supabase } = await requireTeam();
  const [listings, locations] = await Promise.all([
    listListings(supabase),
    listLocations(supabase),
  ]);
  const by = (task: ReturnType<typeof listingTask>) =>
    listings.filter((l) => listingTask(l) === task);
  const card = 'rounded-xl border border-line bg-white p-4';
  const forSaleOnFacebook = listings.filter(
    (l) => l.channel === 'facebook' && l.goal === 'listed' && l.item?.status === 'for_sale',
  );

  return (
    <main className="mx-auto max-w-6xl space-y-10 p-6">
      <h1 className="font-display text-3xl font-bold">Listings</h1>

      <Section title="Sync problems" empty="No problems. Every listing is in step.">
        {by('fix').map((l) => (
          <li key={l.id} className={`${card} flex flex-wrap items-start justify-between gap-3`}>
            <div>
              <p className="font-semibold">
                {CHANNEL[l.channel]}: {title(l)}
              </p>
              <p role="note" className="text-sm text-danger">
                {l.last_error ?? 'Could not sync.'}
              </p>
              <p className="text-sm text-muted">Tried {l.attempts} times.</p>
            </div>
            <RetryButton listingId={l.id} label={`${CHANNEL[l.channel]} listing for ${title(l)}`} />
          </li>
        ))}
      </Section>

      <Section title="Take down on Facebook" empty="Nothing to take down.">
        {by('take_down').map((l) => (
          <li key={l.id} className={`${card} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="font-semibold">{title(l)} is no longer for sale</p>
              {l.url && (
                <a
                  href={l.url}
                  className="text-sm font-semibold text-green underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  Open the post
                </a>
              )}
            </div>
            <DoneButton listingId={l.id} label="Taken down" />
          </li>
        ))}
      </Section>

      <Section title="Post on Facebook" empty="Nothing waiting to be posted.">
        {[...by('post'), ...by('update_post')].map((l) => {
          const price = l.item?.list_price ? formatCents(l.item.list_price) : '';
          const city = siteOf(locations, l.item?.location_id ?? null)?.city?.trim();
          return (
            <li key={l.id} className={`${card} space-y-3`}>
              <p className="font-semibold">
                {title(l)} · {price}
                {listingTask(l) === 'update_post' && (
                  <span className="ml-2 text-sm text-sale">Details changed: update the post</span>
                )}
              </p>
              {l.item?.description && <p className="text-sm">{l.item.description}</p>}
              <div className="flex flex-wrap gap-2">
                <CopyButton text={title(l)} what="title" />
                <CopyButton text={price.replace('$', '')} what="price" />
                <CopyButton
                  text={[
                    l.item?.description ?? title(l),
                    l.item?.condition &&
                      `Condition: ${conditionText(l.item.condition, l.item.condition_note)}`,
                    city && `Pick up in ${city}.`,
                  ]
                    .filter(Boolean)
                    .join('\n\n')}
                  what="description"
                />
              </div>
              <Photos l={l} />
              {listingTask(l) === 'update_post' ? (
                <DoneButton listingId={l.id} label="Post updated" />
              ) : (
                <PostedForm listingId={l.id} title={title(l)} />
              )}
            </li>
          );
        })}
      </Section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold">Sold on Facebook</h2>
        <p className="text-sm text-muted">
          The buyer pays at handover. Recording the sale takes it off every other channel.
        </p>
        <div className={card}>
          <FacebookSaleForm
            items={forSaleOnFacebook.map((l) => ({ id: l.item!.id, title: title(l) }))}
          />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold">Live listings</h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Live and syncing listings</caption>
            <thead className="border-b border-line text-muted">
              <tr>
                <th scope="col" className="p-3">
                  Thing
                </th>
                <th scope="col" className="p-3">
                  Channel
                </th>
                <th scope="col" className="p-3">
                  Status
                </th>
                <th scope="col" className="p-3">
                  Link
                </th>
              </tr>
            </thead>
            <tbody>
              {[...by('live'), ...by('syncing')].map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="p-3 font-semibold">{title(l)}</td>
                  <td className="p-3">{CHANNEL[l.channel]}</td>
                  <td className="p-3">{listingTask(l) === 'live' ? 'Live' : 'Syncing'}</td>
                  <td className="p-3">
                    {l.url && (
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-green underline"
                      >
                        Open
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
