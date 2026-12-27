import {
  changeLine,
  listMySpaces,
  listMyTeam,
  listTeamChanges,
  listTeamsIAmOn,
} from '@storage/api';
import { OFFICE_TZ } from '@storage/core';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireSignedIn } from '@/lib/auth';
import { MyTeam, OtherTeams } from './team-view';

export const metadata: Metadata = { title: 'My team' };

/** Who may see or manage a customer's things, and the teams of others. The same as Your team in the app. */
export default async function TeamPage() {
  const { supabase, customer } = await requireSignedIn('/account/team');
  // People who work for us have no team of their own.
  if (!customer) redirect('/account');
  const [members, spaces, changes, teams] = await Promise.all([
    listMyTeam(supabase),
    listMySpaces(supabase),
    listTeamChanges(supabase),
    listTeamsIAmOn(supabase),
  ]);
  return (
    <>
      <h1 className="font-display text-3xl font-bold">My team</h1>
      <p className="mt-2 text-muted">
        Let others see or manage your things, such as family or a colleague. They never see your
        bills, card or payouts. You pay for storage, and money from sales comes to you.
      </p>
      <MyTeam members={members} spaces={spaces} />
      <OtherTeams teams={teams} />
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
