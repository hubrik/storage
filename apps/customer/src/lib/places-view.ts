// Whether My places shows the whole places, everything in them, or their map. Kept on this phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

const VIEWS = ['overview', 'list', 'map'] as const;
export type PlacesView = (typeof VIEWS)[number];
const KEY = 'places-view';

export function usePlacesView(): [PlacesView, (view: PlacesView) => void] {
  const [view, setView] = useState<PlacesView>('overview');
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((saved) => setView(VIEWS.find((v) => v === saved) ?? 'overview'))
      .catch(() => undefined);
  }, []);
  const change = useCallback((next: PlacesView) => {
    setView(next);
    AsyncStorage.setItem(KEY, next).catch(() => undefined);
  }, []);
  return [view, change];
}
