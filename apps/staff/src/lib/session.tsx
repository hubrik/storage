import type { Session } from '@supabase/supabase-js';
import { getMyProfile, getSecondStep, type Profile, type SecondStep } from '@storage/api';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { supabase } from './supabase';

type SessionState = {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  refreshProfile: () => Promise<void>;
  /** Null until the server has answered, such as without signal: the app opens, and the server still checks. */
  secondStep: SecondStep | null;
  refreshSecondStep: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [secondStep, setSecondStep] = useState<SecondStep | null>(null);

  async function loadProfile() {
    try {
      setProfile(await getMyProfile(supabase));
    } catch {
      setProfile(null);
    }
  }

  async function loadSecondStep() {
    try {
      setSecondStep(await getSecondStep(supabase));
    } catch {
      // No signal: keep what we knew.
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) await Promise.all([loadProfile(), loadSecondStep()]);
      setLoading(false);
    });
    let latest: Session | null = null;
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      latest = next;
      if (!next) setSession(null);
      // Defer: Supabase warns against awaiting other calls inside this callback.
      setTimeout(async () => {
        if (next) {
          // First, so that the app does not open for a moment before it asks.
          await loadSecondStep();
          if (latest !== next) return; // Signed out, or refreshed, in the meantime.
          setSession(next);
          void loadProfile();
        } else {
          setProfile(null);
          setSecondStep(null);
        }
      }, 0);
    });
    // An admin can start to require it while the app is open.
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void supabase.auth.getSession().then(({ data }) => {
        if (data.session) void loadSecondStep();
      });
    });
    return () => {
      data.subscription.unsubscribe();
      app.remove();
    };
  }, []);

  return (
    <SessionContext.Provider
      value={{
        loading,
        session,
        profile,
        refreshProfile: loadProfile,
        secondStep,
        refreshSecondStep: loadSecondStep,
      }}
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
