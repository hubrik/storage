// Offering space at home to store other people's things: whether they can, and how it stands.
import { getMyHosting, type Hosting } from '@storage/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from '@/lib/supabase';

/** Asked again each time the screen is opened. */
export function useHosting() {
  const [hosting, setHosting] = useState<Hosting>();
  const [problem, setProblem] = useState<string>();
  const reload = useCallback(async () => {
    try {
      setHosting(await getMyHosting(supabase));
      setProblem(undefined);
    } catch {
      setProblem('Could not load this. Check your connection.');
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return { hosting, problem, reload };
}
