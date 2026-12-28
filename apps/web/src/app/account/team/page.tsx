import {
  changeLine,
  getMyTeamSpace,
  listMySpaces,
  listMyTeam,
  listOwnPlaces,
  listTeamChanges,
  listTeamsIAmOn,
  listTeamsIShareWith,
} from '@storage/api';
import { OFFICE_TZ, sharedSpaces } from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireSignedIn } from '@/lib/auth';
import { withOf } from '@/lib/whose';
import { MyTeam, OtherTeams, TeamName } from './team-view';

export const metadata: Metadata = { title: 'My team' };

/** Who may see or manage a customer's things, and the teams of others. The same as Your team in the app. */
export default async function TeamPage() {
  const { supabase, profile, customer } = await requireSignedIn('/account/team');
  // People who work for us have no team of their own.
  if (!customer) redirect('/account');
  const [members, spaces, changes, teams, sharedBack, mine, places] = await Promise.all([
    listMyTeam(supabase),
    listMySpaces(supabase),
    listTeamChanges(supabase),
    listTeamsIAmOn(supabase),
    listTeamsIShareWith(supabase),
    getMyTeamSpace(supabase),
    listOwnPlaces(supabase, profile.id),
  ]);
  const shared = sharedSpaces(places);
  return (
    <>
      <h1 className="font-display text-3xl font-bold">My team</h1>
      <p className="mt-2 text-muted">
        For family, or people you work with. A shared space belongs to the team, and everyone on it
        sees what is there. They never see your bills, card or payouts. You pay for storage, and
        money from sales comes to you.
      </p>
      <TeamName key={mine.name} name={mine.name} />
      <section aria-labelledby="shared" className="mt-3 rounded-xl border border-line bg-white p-4">
        <h2 id="shared" className="font-semibold">
          Shared spaces
        </h2>
        {shared.length > 0 ? (
          <ul className="mt-1 flex flex-wrap gap-x-5">
            {shared.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/places/${p.id}`}
                  className="flex min-h-11 items-center underline [overflow-wrap:anywhere]"
                >
                  {p.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">
            None yet. Open one of{' '}
            <Link href={withOf('/places', profile.id)} className="underline">
              your places
            </Link>{' '}
            and make it a shared space.
          </p>
        )}
      </section>
      <MyTeam members={members} spaces={spaces} shares={mine.shared} />
      <OtherTeams teams={teams} sharedBack={sharedBack} />
      {changes.length > 0 && (
        <section aria-labelledby="changes" className="mt-8">
          <h2 id="changes" className="font-display text-xl font-bold">
            What my team did
          </h2>
          <ul className="mt-3 flex flex-col gap-3 rounded-xl border border-line bg-white p-4 [overflow-wrap:anywhere]">
            {changes.map((c) => (
              <li key={`${c.id} ${c.what}`}>
                {changeLine(c)}
                <span className="block text-sm text-muted">
                  {new Date(c.at).toLocaleDateString('en-CA', {
                    month: 'short',
                    day: 'numeric',
                    timeZone: OFFICE_TZ,
                  })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
