import {
  allStuffTitle,
  deliveryOf,
  describeItem,
  factsOf,
  getBinsToDeliver,
  getSorting,
  galleryPhotos,
  itemName,
  listAllStuff,
  listCategories,
  listPhoto,
  listSameWords,
  managedAccounts,
  ownerChoices,
  ownerKey,
  photoUrls,
  sortLineOf,
  stuffMark,
  wordsOf,
} from '@storage/api';
import { dayName, formatCents } from '@storage/core';
import Link from 'next/link';
import { AiQuestion } from '@/components/ai-help';
import { requireSignedIn } from '@/lib/auth';
import { myOpenings } from '@/lib/openings';
import { loadWhose, withOf } from '@/lib/whose';
import { StuffList, type ListedThing } from './stuff-list';
import { WaysToStart } from './ways-to-start';

/**
 * Everything a customer owns that we know of, with us and in their own places, and in the same list what
 * their teams have and others share with them. The filters narrow it to one of those.
 */
export default async function StuffPage() {
  const { supabase, profile, customer } = await requireSignedIn('/stuff');
  if (!customer) return null;
  const { all, invitations } = await loadWhose(supabase, profile.id, undefined);
  /** Also things of others. */
  const several = all.length > 1;

  const [stuff, categories, sameWords, accounts, open] = await Promise.all([
    listAllStuff(supabase, all),
    listCategories(supabase),
    listSameWords(supabase),
    Promise.all(
      managedAccounts(all).map(async (of) => {
        // The list works without these.
        const [sorting, bins] = await Promise.all([
          getSorting(supabase, of.ownerId).catch(() => null),
          getBinsToDeliver(supabase, of.ownerId).catch(() => []),
        ]);
        return { of, sorting, bins };
      }),
    ),
    myOpenings(),
  ]);
  const { items, owners } = stuff;
  const line = sortLineOf(accounts, items);
  const askAi = accounts[0]?.sorting?.ask;
  const coming = items.find(deliveryOf);
  const delivery = coming && deliveryOf(coming);
  const toBring = accounts.find((a) => a.bins.length > 0);
  // Deliveries are about one account at a time.
  const deliverTo = coming?.owner_id ?? toBring?.of.ownerId;
  const price = toBring?.bins[0]?.price_cents;
  /** For addresses of pages about one account. */
  const ofAccount = (ownerId: string | undefined) =>
    several ? all.find((i) => i.ownerId === ownerId)?.key : undefined;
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
      mark: stuffMark(item, owners, all),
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
        <h1 className="font-display text-3xl font-bold">{allStuffTitle(all)}</h1>
        {things.length > 0 && (
          <Link
            href="/stuff/add"
            className="flex min-h-11 items-center rounded-xl bg-ink px-4 font-semibold text-white"
          >
            Add things
          </Link>
        )}
      </div>
      {invitations.map((i) => (
        <p key={i.id} className="mt-4 rounded-xl bg-green-tint p-4">
          {i.owner_name} invited you to {i.team_name ?? 'their team'}.{' '}
          <Link href="/account/team" className="font-semibold underline">
            Say yes or no
          </Link>
        </p>
      ))}
      {askAi && things.length > 0 && (
        <div className="mt-4">
          <AiQuestion allowed={null} />
        </div>
      )}
      {line && (
        <Link
          href={withOf('/stuff/check', ofAccount(line.account.of.ownerId))}
          className={`mt-4 flex min-h-11 flex-wrap items-baseline gap-x-3 rounded-xl border p-4 hover:border-ink ${line.toDo ? 'border-sale bg-sale-tint' : 'border-line bg-white'}`}
        >
          <span className="font-semibold underline">{line.label}</span>
          <span className="text-sm">{line.detail}</span>
        </Link>
      )}
      {deliverTo && (
        <Link
          href={withOf('/deliveries', ofAccount(deliverTo))}
          className="mt-4 flex min-h-11 flex-wrap items-baseline gap-x-3 rounded-xl border border-line bg-white p-4 hover:border-ink"
        >
          <span className="font-semibold underline">
            {delivery ? `Delivery ${dayName(delivery.delivery_date)}` : 'Have a bin delivered'}
          </span>
          <span className="text-sm">
            To {deliverTo === profile.id ? 'your' : 'their'} door
            {!delivery && price ? ` for ${formatCents(price)}` : ''}
          </span>
        </Link>
      )}
      {things.length > 0 ? (
        <StuffList
          things={things}
          categories={categories}
          sameWords={sameWords}
          owners={ownerChoices({ items: kept, owners }, all)}
          open={open}
          theirs={several}
        />
      ) : (
        <WaysToStart db={supabase} storage={open.storage} />
      )}
    </>
  );
}
