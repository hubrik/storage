// Whose things the app shows: their own, or those of someone whose team they are on.
import { answerTeamInvitation, listTeamsIAmOn, type Team } from '@storage/api';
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

export type Inventory = {
  ownerId?: string;
  /** Null for their own. */
  name: string | null;
  canManage: boolean;
  /** Pickups are about the whole inventory, not about some places. */
  everything: boolean;
};

type TeamsState = {
  /** The teams they joined. */
  teams: Team[];
  invitations: Team[];
  /** What the Stuff and Pickup tabs show. */
  current: Inventory;
  choose: (ownerId: string | undefined) => void;
  /** What they may do with the things of this person. */
  accessTo: (ownerId: string | undefined) => Inventory;
  answer: (invitation: Team, accept: boolean) => Promise<void>;
  reload: () => Promise<void>;
};

const TeamsContext = createContext<TeamsState | null>(null);
const KEY = 'whose-things';

export const firstName = (name: string) => name.split(' ')[0] ?? name;

export function TeamsProvider({ children }: { children: ReactNode }) {
  const userId = useSession().session?.user.id;
  // With whose they are, so that nothing of the last person stays after signing in as another.
  const [loaded, setLoaded] = useState<{ for: string; all: Team[] }>();
  const [chosen, setChosen] = useState<string>();

  const reload = useCallback(async () => {
    if (!userId) return;
    try {
      const all = await listTeamsIAmOn(supabase);
      setLoaded({ for: userId, all });
    } catch {
      // Without a connection their own things still show. The next look at Stuff asks again.
    }
  }, [userId]);

  useEffect(() => {
    const t = setTimeout(() => void reload(), 0);
    AsyncStorage.getItem(KEY)
      .then((saved) => setChosen(saved ?? undefined))
      .catch(() => undefined);
    return () => clearTimeout(t);
  }, [reload]);

  const choose = useCallback((ownerId: string | undefined) => {
    setChosen(ownerId);
    const kept = ownerId ? AsyncStorage.setItem(KEY, ownerId) : AsyncStorage.removeItem(KEY);
    kept.catch(() => undefined);
  }, []);

  const value = useMemo<TeamsState>(() => {
    const all = loaded && loaded.for === userId ? loaded.all : [];
    const teams = all.filter((t) => t.joined);
    const own: Inventory = { ownerId: userId, name: null, canManage: true, everything: true };
    const accessTo = (ownerId: string | undefined): Inventory => {
      if (ownerId === userId) return own;
      const team = teams.find((t) => t.owner_id === ownerId);
      return {
        ownerId,
        name: team?.owner_name ?? 'Someone else',
        canManage: team?.role === 'manage',
        everything: !!team?.everything,
      };
    };
    return {
      teams,
      invitations: all.filter((t) => !t.joined),
      // Taken off a team they were looking at: back to their own.
      current: teams.some((t) => t.owner_id === chosen) ? accessTo(chosen) : own,
      choose,
      accessTo,
      answer: async (invitation, accept) => {
        await answerTeamInvitation(supabase, invitation.id, accept);
        await reload();
        if (accept) choose(invitation.owner_id);
      },
      reload,
    };
  }, [loaded, userId, chosen, choose, reload]);

  return <TeamsContext.Provider value={value}>{children}</TeamsContext.Provider>;
}

export function useTeams(): TeamsState {
  const ctx = useContext(TeamsContext);
  if (!ctx) throw new Error('useTeams must be used inside TeamsProvider');
  return ctx;
}
