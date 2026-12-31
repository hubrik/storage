// The spaces someone hosts at, and who stores there. Asked again each time a screen opens.
import { getHostWork, type HostStay, type HostVisit, type HostWork } from '@storage/api';
import { useCallback } from 'react';
import { useLoad } from './load';
import { supabase } from './supabase';

const load = () => getHostWork(supabase);

export const useHostWork = () => useLoad(load);

/** One person's things, with the space they are at. */
export function useHostStay(stayId: string) {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      for (const place of await load()) {
        const stay = place.stays.find((s) => s.id === stayId);
        if (stay) return { place, stay };
      }
      return null;
    }, [stayId]),
  );
  return { found: data, error, reload };
}

/** One visit, with who stores there. The stay is missing until the host says yes. */
export function useHostVisit(visitId: string) {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      for (const place of await load()) {
        const visit = place.visits.find((v) => v.id === visitId);
        if (visit) return { place, visit, stay: place.stays.find((s) => s.id === visit.stay_id) };
      }
      return null;
    }, [visitId]),
  );
  return { found: data, error, reload };
}

/** They are here with new things: only then can what is stored be moved or named. */
export const openVisit = ({ place, stay }: Found): HostVisit | undefined =>
  place.visits.find((v) => v.stay_id === stay.id && v.kind === 'in' && v.status === 'open');

export type Found = { place: HostWork; stay: HostStay };

const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
export const things = (n: number) => count(n, 'thing', 'things');

/** "3 of 10 bins and 0 of 2 large things". */
export const roomLine = (w: HostWork) =>
  `${w.bins_used} of ${count(w.bins_max, 'bin', 'bins')} and ${w.large_used} of ${count(w.large_max, 'large thing', 'large things')} in use.`;
