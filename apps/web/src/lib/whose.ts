import 'server-only';
import { listTeamsIAmOn, type StorageClient, type Team } from '@storage/api';

export type Whose = {
  /** Whose things the page is about. */
  ownerId: string;
  /** Someone else, whose team they are on. Left out: they look at their own. */
  team?: Team;
  teams: Team[];
  invitations: Team[];
  /** Booking, selling and changing, not only looking. */
  canManage: boolean;
};

/** Whose things a page shows, from `of` in its address. Anyone else in there, or a team they are no longer on: their own. */
export async function loadWhose(
  db: StorageClient,
  userId: string,
  of: string | string[] | undefined,
): Promise<Whose> {
  const all = await listTeamsIAmOn(db);
  const teams = all.filter((t) => t.joined);
  const team = teams.find((t) => t.owner_id === of);
  return {
    ownerId: team?.owner_id ?? userId,
    team,
    teams,
    invitations: all.filter((t) => !t.joined),
    canManage: !team || team.role === 'manage',
  };
}
