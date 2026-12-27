import 'server-only';
import {
  getMyTeamSpace,
  inventories,
  inventoryOf,
  listTeamsIAmOn,
  pickInventory,
  type Inventories,
  type Inventory,
  type MyTeamSpace,
  type StorageClient,
  type Team,
} from '@storage/api';

export type Whose = {
  /** Whose account holds what the page is about. */
  ownerId: string;
  /** Someone else, whose team they are on. Left out: the account is their own. */
  team?: Team;
  teams: Team[];
  invitations: Team[];
  /** Their own team, which others can be on. */
  mine: MyTeamSpace;
  /** All they can choose from, and the one that is shown. */
  all: Inventories;
  current: Inventory;
  /** For addresses, to come back to the same things. Left out: there is nothing to choose from. */
  of?: string;
  /** Booking, selling and changing, not only looking. */
  canManage: boolean;
};

type Choice = Pick<Whose, 'all' | 'mine' | 'teams' | 'invitations'>;

const about = (choice: Choice, current: Inventory): Whose => ({
  ...choice,
  ownerId: current.ownerId,
  team: choice.teams.find((t) => t.owner_id === current.ownerId),
  current,
  of: choice.all.length > 1 ? current.key : undefined,
  canManage: current.canManage,
});

/** Whose things a page shows, from `of` in its address. Anyone else in there, or a team they are no longer on: their own. */
export async function loadWhose(
  db: StorageClient,
  userId: string,
  of: string | string[] | undefined,
): Promise<Whose> {
  const [teams, mine] = await Promise.all([listTeamsIAmOn(db), getMyTeamSpace(db)]);
  const all = inventories(userId, teams, mine);
  return about(
    {
      all,
      mine,
      teams: teams.filter((t) => t.joined),
      invitations: teams.filter((t) => !t.joined),
    },
    pickInventory(all, typeof of === 'string' ? of : undefined, mine),
  );
}

/** The same page, about the same things. */
export const withOf = (href: string, of: string | undefined) =>
  of ? `${href}?${new URLSearchParams({ of })}` : href;

/** Whose this one thing or place is. For its own page, where nothing is chosen. */
export async function whoseIs(
  db: StorageClient,
  userId: string,
  it: { owner_id: string; shared: boolean },
): Promise<Whose> {
  const whose = await loadWhose(db, userId, undefined);
  const current = inventoryOf(whose.all, it.owner_id, it.shared) ?? {
    ...whose.current,
    key: it.owner_id,
    ownerId: it.owner_id,
    canManage: it.owner_id === userId,
    everything: false,
  };
  return about(whose, current);
}

/** "All our stuff", back to the list. */
export const allOf = ({ name, team }: Inventory) =>
  team !== null ? 'All our stuff' : name === null ? 'All my stuff' : `All of ${name}’s stuff`;
