// Loads the customer's things and photo links, and reloads on focus.
import { listMyItems, photoUrls, type MyItem } from '@storage/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from './session';
import { supabase } from './supabase';

export type Stuff = {
  items: MyItem[];
  photos: Record<string, string>;
  loading: boolean;
  error?: string;
  reload: () => Promise<void>;
};

export function useStuff(): Stuff {
  const userId = useSession().session?.user.id;
  const [items, setItems] = useState<MyItem[]>([]);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const nextItems = await listMyItems(supabase, userId);
      const firstPhotos = nextItems.flatMap((i) => (i.photos[0] ? [i.photos[0].storage_path] : []));
      setPhotos(await photoUrls(supabase, firstPhotos).catch(() => ({})));
      setItems(nextItems);
      setError(undefined);
    } catch {
      setError('Could not load your things. Pull down to try again.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  // Load once signed in, and again whenever the screen comes back into view
  // (after selling or bringing something home from the item screen).
  useEffect(() => {
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [reload]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { items, photos, loading, error, reload };
}

/** Name shown for an item; staff may not have named it yet. */
export const itemName = (item: Pick<MyItem, 'title'>) => item.title?.trim() || 'Unnamed item';
