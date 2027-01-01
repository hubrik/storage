import { getHomePlan, listBinOwners, listOwnPlaces, mayChangeOwnPlaces } from '@storage/api';
import { canAddRoom, choicesForAdding, placeRows } from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose, withOf } from '@/lib/whose';
import { AddThings } from './add-things';

export const metadata: Metadata = { title: 'Add things' };

/** New things in places of their own: a photo or a name of each, and then where they go. */
export default async function AddThingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/stuff/add');
  if (!customer) return null;
  const params = await searchParams;
  const whose = await loadWhose(supabase, profile.id, params.of);
  const { ownerId, team, current, canManage, of } = whose;
  const [all, on, plan, binOwners] = await Promise.all([
    listOwnPlaces(supabase, ownerId),
    // Of someone else's account that cannot be read. The database checks when something is added.
    team ? true : mayChangeOwnPlaces(supabase, ownerId),
    getHomePlan(supabase, ownerId),
    listBinOwners(supabase, ownerId),
  ]);
  const places =
    current.shared === undefined ? all : all.filter((p) => p.shared === current.shared);
  /** The page they came from. */
  const at = z.uuid().safeParse(params.place).data;
  const canPlaces = on && canManage && (current.everything || current.team !== null);

  return (
    <>
      <Link
        href={withOf('/stuff', of)}
        className="inline-flex min-h-11 items-center font-semibold underline"
      >
        Back to My stuff
      </Link>
      <h1 className="font-display text-3xl font-bold">Add things</h1>
      <WhoseThings href="/stuff/add" whose={whose} />
      {!on || !canManage ? (
        <p className="mt-6">
          {on
            ? 'You can look at these things, but not add to them.'
            : 'Adding things at home is switched off for your account.'}{' '}
          {!on && (
            <Link href="/contact" className="underline">
              Ask us about it
            </Link>
          )}
        </p>
      ) : places.length === 0 && !canPlaces ? (
        <p className="mt-6">There is no place to add things to yet.</p>
      ) : (
        <AddThings
          // What is on the list for one person never ends up with another.
          key={current.key}
          ai={profile.ai_allowed}
          places={places}
          rows={placeRows(
            places,
            choicesForAdding(places).map((c) => c.place),
          )}
          start={places.find((p) => p.id === at)?.id}
          plan={plan}
          canRoom={canAddRoom(plan)}
          canPlaces={canPlaces}
          ownerId={ownerId}
          shared={current.team !== null}
          team={current.team ?? whose.mine.name ?? 'My team'}
          ownBins={Object.entries(binOwners).flatMap(([id, o]) => (o.whose === null ? [id] : []))}
          isMine={!team}
        />
      )}
    </>
  );
}
