// Whether My places shows the whole places or everything in them. Kept on this phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

export type PlacesView = 'overview' | 'list';
const KEY = 'places-view';

export function usePlacesView(): [PlacesView, (view: PlacesView) => void] {
  const [view, setView] = useState<PlacesView>('overview');
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((saved) => saved === 'list' && setView('list'))
      .catch(() => undefined);
  }, []);
  const change = useCallback((next: PlacesView) => {
    setView(next);
    AsyncStorage.setItem(KEY, next).catch(() => undefined);
  }, []);
  return [view, change];
}
