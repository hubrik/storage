import type { Session } from '@supabase/supabase-js';
import { ALL_OPEN, getMyOpenings, getMyProfile, type Openings, type Profile } from '@storage/api';
import { Image } from 'expo-image';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';

type SessionState = {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  /** What of storage, selling and bills they get to see. */
  open: Openings;
  refreshProfile: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [open, setOpen] = useState(ALL_OPEN);

  async function loadProfile() {
    try {
      const [mine, seen] = await Promise.all([getMyProfile(supabase), getMyOpenings(supabase)]);
      setOpen(seen);
      setProfile(mine);
    } catch {
      setProfile(null);
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) await loadProfile();
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      // Photos of their things do not stay on a phone they signed out of.
      if (event === 'SIGNED_OUT') {
        void Image.clearDiskCache().catch(() => undefined);
        void Image.clearMemoryCache().catch(() => undefined);
      }
      // Defer: Supabase warns against awaiting other calls inside this callback.
      setTimeout(() => {
        if (next) void loadProfile();
        else setProfile(null);
      }, 0);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <SessionContext.Provider
      value={{ loading, session, profile, open, refreshProfile: loadProfile }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
