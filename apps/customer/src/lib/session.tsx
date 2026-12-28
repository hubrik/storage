import type { Session } from '@supabase/supabase-js';
import { getMyProfile, type Profile } from '@storage/api';
import { Image } from 'expo-image';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';

type SessionState = {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  refreshProfile: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  async function loadProfile() {
    try {
      setProfile(await getMyProfile(supabase));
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
    <SessionContext.Provider value={{ loading, session, profile, refreshProfile: loadProfile }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
