import {
  deliveryOf,
  describeItem,
  factsOf,
  getBinsToDeliver,
  getSorting,
  galleryPhotos,
  itemName,
  listCategories,
  listPhoto,
  listSameWords,
  listStuff,
  ownerChoices,
  ownerKey,
  ownerMark,
  photoUrls,
  sortLine,
  sortNews,
  whoseTitle,
  wordsOf,
} from '@storage/api';
import { dayName, formatCents } from '@storage/core';
import Link from 'next/link';
import { AiQuestion } from '@/components/ai-help';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { myOpenings } from '@/lib/openings';
import { loadWhose, withOf } from '@/lib/whose';
import { StuffList, type ListedThing } from './stuff-list';
import { WaysToStart } from './ways-to-start';

/**
 * Everything a customer owns that we know of: with us, and in their own places. For a team also what
 * others have in its spaces.
 */
export default async function StuffPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/stuff');
  if (!customer) return null;
  const whose = await loadWhose(supabase, profile.id, (await searchParams).of);
  const { team, ownerId, invitations, current, of, canManage } = whose;

  const [stuff, categories, sameWords, sorting, bins, open] = await Promise.all([
    listStuff(supabase, current),
    listCategories(supabase),
    listSameWords(supabase),
    // The list works without it.
    getSorting(supabase, ownerId).catch(() => null),
    getBinsToDeliver(supabase, ownerId).catch(() => []),
    myOpenings(),
  ]);
  const { items, owners } = stuff;
  // Sorting is about what is on this account, not about what others have in its spaces.
  const line =
    canManage &&
    sorting &&
    sortLine(
      sortNews(
        sorting,
        items.filter((i) => !owners[i.id]),
      ),
    );
  const delivery = items.map(deliveryOf).find((d) => d);
  const price = bins[0]?.price_cents;
  const kept = items.filter((i) => i.status !== 'returned');
  // The list is still useful when the pictures cannot be shown.
  const urls = await photoUrls(
    supabase,
    kept.flatMap((i) => listPhoto(i) ?? []),
  ).catch((): Record<string, string> => ({}));
  const things = kept.map((item): ListedThing => {
    const photo = listPhoto(item);
    return {
      ...factsOf(item),
      owner: ownerKey(item),
      mark: ownerMark(owners[item.id]),
      ...describeItem(item),
      title: itemName(item),
      photo: photo ? urls[photo] : undefined,
      photos: galleryPhotos(item).map((p) => p.storage_path),
      words: [...wordsOf(item, categories), owners[item.id]?.whose],
    };
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">{whoseTitle(current, 'stuff')}</h1>
        {canManage && (things.length > 0 || team || current.team !== null) && (
          <Link
            href={withOf('/stuff/add', of)}
            className="flex min-h-11 items-center rounded-xl bg-ink px-4 font-semibold text-white"
          >
            Add things
          </Link>
        )}
      </div>
      <WhoseThings href="/stuff" whose={whose} />
      {invitations.map((i) => (
        <p key={i.id} className="mt-4 rounded-xl bg-green-tint p-4">
          {i.owner_name} invited you to {i.team_name ?? 'their team'}.{' '}
          <Link href="/account/team" className="font-semibold underline">
            Say yes or no
          </Link>
        </p>
      ))}
      {sorting?.ask && things.length > 0 && (
        <div className="mt-4">
          <AiQuestion allowed={null} />
        </div>
      )}
      {line && (
        <Link
          href={withOf('/stuff/check', of)}
          className={`mt-4 flex min-h-11 flex-wrap items-baseline gap-x-3 rounded-xl border p-4 hover:border-ink ${line.toDo ? 'border-sale bg-sale-tint' : 'border-line bg-white'}`}
        >
          <span className="font-semibold underline">{line.label}</span>
          <span className="text-sm">{line.detail}</span>
        </Link>
      )}
      {(delivery || (canManage && bins.length > 0)) && (
        <Link
          href={withOf('/deliveries', of)}
          className="mt-4 flex min-h-11 flex-wrap items-baseline gap-x-3 rounded-xl border border-line bg-white p-4 hover:border-ink"
        >
          <span className="font-semibold underline">
            {delivery ? `Delivery ${dayName(delivery.delivery_date)}` : 'Have a bin delivered'}
          </span>
          <span className="text-sm">
            To {team ? 'their' : 'your'} door
            {!delivery && price ? ` for ${formatCents(price)}` : ''}
          </span>
        </Link>
      )}
      {things.length > 0 ? (
        <StuffList
          // Other things start without the search and filters of the last.
          key={current.key}
          things={things}
          categories={categories}
          sameWords={sameWords}
          owners={ownerChoices({ items: kept, owners }, current)}
          of={of}
          open={open}
          theirs={current.name !== null || current.team !== null}
        />
      ) : team || current.team !== null ? (
        <p className="mt-6 rounded-xl border border-line bg-white p-8 text-center text-muted">
          Nothing to show here yet.
        </p>
      ) : (
        <WaysToStart db={supabase} storage={open.storage} />
      )}
    </>
  );
}
