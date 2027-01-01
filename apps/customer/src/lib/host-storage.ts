// Where they store with a host. Asked again each time the screen opens, and every few seconds while
// the two of them stand at the door.
import { getHostStorage, type HostStorage } from '@storage/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from '@/lib/supabase';

const LOOK_AGAIN = 5000;
const SOON = 3 * 60 * 60 * 1000;

/** They stand at the door, or a card is being charged. */
const changing = (all: HostStorage) =>
  all.payments.some((p) => p.status === 'due' || p.status === 'processing') ||
  all.stays.some(
    ({ visit: v }) =>
      v?.status === 'open' ||
      v?.status === 'checking' ||
      (v?.status === 'booked' && Date.parse(v.starts_at) - Date.now() < SOON),
  );

export function useHostStorage() {
  const [storage, setStorage] = useState<HostStorage>();
  const [problem, setProblem] = useState<string>();
  const reload = useCallback(async () => {
    try {
      const all = await getHostStorage(supabase);
      setStorage(all);
      setProblem(undefined);
      return all;
    } catch {
      setProblem('Could not load this. Check your connection.');
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let gone = false;
      const look = async () => {
        const all = await reload();
        if (!gone && all && changing(all)) timer = setTimeout(() => void look(), LOOK_AGAIN);
      };
      void look();
      return () => {
        gone = true;
        clearTimeout(timer);
      };
    }, [reload]),
  );
  return { storage, problem, reload };
}
