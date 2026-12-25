// Loads the things of whoever is chosen, and photo links, and reloads whenever the screen comes into view.
import {
  listCategories,
  listMyItems,
  listSameWords,
  photoUrls,
  type Category,
  type MyItem,
} from '@storage/api';
import { mainPhoto, type SameWord } from '@storage/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from './supabase';
import { useTeams } from './teams';

export type Stuff = {
  items: MyItem[];
  /** Links to photos, by path. */
  photos: Record<string, string>;
  categories: Category[];
  sameWords: SameWord[];
  /** Until the things have been loaded once. */
  loading: boolean;
  error?: string;
  reload: () => Promise<void>;
};

const LINK_SECONDS = 3600;
/** Links still good for a while, so that coming back to the list does not ask for them all again. */
const links = new Map<string, { url: string; until: number }>();

async function linksTo(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const missing = paths.filter((p) => (links.get(p)?.until ?? 0) < now);
  const fresh = await photoUrls(supabase, missing, LINK_SECONDS).catch(() => ({}));
  const until = now + (LINK_SECONDS - 600) * 1000;
  for (const [path, url] of Object.entries(fresh)) links.set(path, { url, until });
  return Object.fromEntries(
    paths.flatMap((p) => {
      const url = links.get(p)?.url;
      return url ? [[p, url]] : [];
    }),
  );
}

/** Where the small copy of a photo is, or the photo itself until there is one. */
export const smallest = (photo: MyItem['photos'][number]) => photo.thumb_path ?? photo.storage_path;

export function listPhoto(item: MyItem): string | undefined {
  const photo = mainPhoto(item.photos);
  return photo && smallest(photo);
}

export function useStuff(): Stuff {
  const { current, reload: reloadTeams } = useTeams();
  const { ownerId } = current;
  const [items, setItems] = useState<MyItem[]>([]);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [categories, setCategories] = useState<Category[]>([]);
  const [sameWords, setSameWords] = useState<SameWord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    if (!ownerId) return;
    void reloadTeams();
    // Without these the list still works: no names for kinds, and no words that mean the same.
    listCategories(supabase)
      .then(setCategories)
      .catch(() => undefined);
    listSameWords(supabase)
      .then(setSameWords)
      .catch(() => undefined);
    try {
      const next = await listMyItems(supabase, ownerId);
      setItems(next);
      setError(undefined);
      setLoading(false);
      setPhotos(await linksTo(next.flatMap((i) => listPhoto(i) ?? [])));
    } catch {
      setError('Could not load the things. Pull down to try again.');
    } finally {
      setLoading(false);
    }
  }, [ownerId, reloadTeams]);

  // Once signed in, and again after selling or bringing something home from the item screen.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { items, photos, categories, sameWords, loading, error, reload };
}

/** Name shown for an item; staff may not have named it yet. */
export const itemName = (item: Pick<MyItem, 'title'>) => item.title?.trim() || 'Unnamed item';
