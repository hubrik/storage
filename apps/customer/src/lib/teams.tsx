// Whose things the app shows: their own, those of someone whose team they are on, or those of a team.
import {
  answerTeamInvitation,
  getMyTeamSpace,
  inventories,
  inventoryOf,
  listTeamsIAmOn,
  pickInventory,
  type Inventories,
  type Inventory,
  type MyTeamSpace,
  type Team,
} from '@storage/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useSession } from './session';
import { supabase } from './supabase';

type TeamsState = {
  /** The teams they joined. */
  teams: Team[];
  invitations: Team[];
  /** Their own team. */
  mine: MyTeamSpace;
  /** What they can choose from, all of it on My stuff. */
  all: Inventories;
  /** Whether the teams are known, or cannot be reached. Until then `all` is only their own. */
  ready: boolean;
  /** What the Places tab, adding and Transfer show. */
  current: Omit<Inventory, 'ownerId'> & { ownerId?: string };
  choose: (key: string) => void;
  /** Whose a thing or place is, and what they may do with it. */
  accessTo: (ownerId: string, shared: boolean) => Inventory;
  answer: (invitation: Team, accept: boolean) => Promise<void>;
  reload: () => Promise<void>;
};

const TeamsContext = createContext<TeamsState | null>(null);
const KEY = 'whose-things';
const NOTHING: MyTeamSpace = { name: null, shared: false, own: true };

export function TeamsProvider({ children }: { children: ReactNode }) {
  const userId = useSession().session?.user.id;
  // With whose they are, so that nothing of the last person stays after signing in as another.
  const [loaded, setLoaded] = useState<{ for: string; all: Team[]; mine: MyTeamSpace }>();
  const [chosen, setChosen] = useState<string>();

  const reload = useCallback(async () => {
    if (!userId) return;
    try {
      const [all, mine] = await Promise.all([listTeamsIAmOn(supabase), getMyTeamSpace(supabase)]);
      const next = { for: userId, all, mine };
      // The same one when nothing changed, so that not all that is about it loads again.
      setLoaded((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    } catch {
      // Without a connection their own things still show. The next look at Stuff asks again.
      setLoaded((was) => (was?.for === userId ? was : { for: userId, all: [], mine: NOTHING }));
    }
  }, [userId]);

  useEffect(() => {
    const t = setTimeout(() => void reload(), 0);
    AsyncStorage.getItem(KEY)
      .then((saved) => setChosen(saved ?? undefined))
      .catch(() => undefined);
    return () => clearTimeout(t);
  }, [reload]);

  const choose = useCallback((key: string) => {
    setChosen(key);
    AsyncStorage.setItem(KEY, key).catch(() => undefined);
  }, []);

  const theirs = loaded && loaded.for === userId ? loaded : undefined;
  const all = useMemo(
    () => inventories(userId ?? '', theirs?.all ?? [], theirs?.mine ?? NOTHING),
    [userId, theirs],
  );
  const value = useMemo<TeamsState>(() => {
    const invited = theirs?.all ?? [];
    const teams = invited.filter((t) => t.joined);
    const mine = theirs?.mine ?? NOTHING;
    // Taken off a team they were looking at: back to their own.
    const current = pickInventory(all, chosen, mine);
    return {
      teams,
      invitations: invited.filter((t) => !t.joined),
      mine,
      all,
      ready: theirs !== undefined,
      current: { ...current, ownerId: current.ownerId || undefined },
      choose,
      accessTo: (ownerId, shared) =>
        inventoryOf(all, ownerId, shared) ?? {
          key: ownerId,
          ownerId,
          name: 'Someone else',
          team: null,
          canManage: false,
          everything: false,
          label: 'Someone else',
        },
      answer: async (invitation, accept) => {
        await answerTeamInvitation(supabase, invitation.id, accept);
        await reload();
        // What the team has comes before what else they may see.
        const joined = inventories('', [{ ...invitation, joined: true }], NOTHING)[1];
        if (accept && joined) choose(joined.key);
      },
      reload,
    };
  }, [theirs, all, chosen, choose, reload]);

  return <TeamsContext.Provider value={value}>{children}</TeamsContext.Provider>;
}

export function useTeams(): TeamsState {
  const ctx = useContext(TeamsContext);
  if (!ctx) throw new Error('useTeams must be used inside TeamsProvider');
  return ctx;
}
