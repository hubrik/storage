// Loads the customer's things, photo links and this month's bill, and reloads on focus.
import { getMyBill, listMyItems, photoUrls, type BillPreview, type MyItem } from '@storage/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from './session';
import { supabase } from './supabase';

export type Stuff = {
  items: MyItem[];
  bill: BillPreview | null;
  photos: Record<string, string>;
  loading: boolean;
  error?: string;
  reload: () => Promise<void>;
};

export function useStuff(): Stuff {
  const userId = useSession().session?.user.id;
  const [items, setItems] = useState<MyItem[]>([]);
  const [bill, setBill] = useState<BillPreview | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const [nextItems, nextBill] = await Promise.all([
        listMyItems(supabase, userId),
        getMyBill(supabase),
      ]);
      const firstPhotos = nextItems.flatMap((i) => (i.photos[0] ? [i.photos[0].storage_path] : []));
      setPhotos(await photoUrls(supabase, firstPhotos).catch(() => ({})));
      setItems(nextItems);
      setBill(nextBill);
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

  return { items, bill, photos, loading, error, reload };
}

/** Name shown for an item; staff may not have named it yet. */
export const itemName = (item: Pick<MyItem, 'title'>) => item.title?.trim() || 'Unnamed item';
