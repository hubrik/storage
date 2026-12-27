// How someone likes to see their things: the view and order they used last, kept on this phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { STUFF_SORTS, type StuffSort } from '@storage/core';
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';

const prefsSchema = z.object({
  view: z.enum(['photos', 'list']).catch('photos'),
  sort: z.enum(STUFF_SORTS.map((s) => s.key) as [StuffSort, ...StuffSort[]]).catch('category'),
});
export type StuffPrefs = z.infer<typeof prefsSchema>;
export type StuffView = StuffPrefs['view'];
const KEY = 'stuff-prefs';

export function useStuffPrefs() {
  const [prefs, setPrefs] = useState<StuffPrefs>({ view: 'photos', sort: 'category' });
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((saved) => saved && setPrefs(prefsSchema.parse(JSON.parse(saved))))
      .catch(() => undefined);
  }, []);
  const change = useCallback(
    (part: Partial<StuffPrefs>) => {
      const next = { ...prefs, ...part };
      setPrefs(next);
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
    },
    [prefs],
  );
  return { ...prefs, change };
}
