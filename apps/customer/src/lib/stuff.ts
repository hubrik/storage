// Loads the things of whoever is chosen, and photo links, and reloads whenever the screen comes into view.
import {
  getBinsToDeliver,
  getSorting,
  listCategories,
  listPhoto,
  listSameWords,
  listStuff,
  photoUrls,
  type BinToDeliver,
  type Category,
  type MyItem,
  type Sorting,
  type WhoseInList,
} from '@storage/api';
import type { SameWord } from '@storage/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { useTeams } from './teams';

export type Stuff = {
  items: MyItem[];
  /** Of the things that are not of whoever is chosen, by their id. */
  owners: Record<string, WhoseInList>;
  /** Links to photos, by path. */
  photos: Record<string, string>;
  categories: Category[];
  sameWords: SameWord[];
  /** How putting things in categories is going. Undefined until it is known. */
  sorting?: Sorting;
  /** The bins we can bring to the door. */
  bins: BinToDeliver[];
  /** Until the things have been loaded once. */
  loading: boolean;
  error?: string;
  reload: () => Promise<void>;
};

const LINK_SECONDS = 3600;
/** Links still good for a while, so that coming back to the list does not ask for them all again. */
const links = new Map<string, { url: string; until: number }>();

/** `sign` makes the links: other than for photos of things, for those of places. */
export async function linksTo(
  paths: string[],
  sign: typeof photoUrls = photoUrls,
): Promise<Record<string, string>> {
  const now = Date.now();
  const missing = paths.filter((p) => (links.get(p)?.until ?? 0) < now);
  const fresh = await sign(supabase, missing, LINK_SECONDS).catch(() => ({}));
  const until = now + (LINK_SECONDS - 600) * 1000;
  for (const [path, url] of Object.entries(fresh)) links.set(path, { url, until });
  return Object.fromEntries(
    paths.flatMap((p) => {
      const url = links.get(p)?.url;
      return url ? [[p, url]] : [];
    }),
  );
}

export function useStuff(): Stuff {
  const { current, reload: reloadTeams } = useTeams();
  const { ownerId, shared, team } = current;
  const [{ items, owners }, setStuff] = useState<Pick<Stuff, 'items' | 'owners'>>({
    items: [],
    owners: {},
  });
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [categories, setCategories] = useState<Category[]>([]);
  const [sameWords, setSameWords] = useState<SameWord[]>([]);
  const [sorting, setSorting] = useState<Sorting>();
  const [bins, setBins] = useState<BinToDeliver[]>([]);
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
    getSorting(supabase, ownerId)
      .then(setSorting)
      .catch(() => undefined);
    getBinsToDeliver(supabase, ownerId)
      .then(setBins)
      .catch(() => undefined);
    try {
      const next = await listStuff(supabase, { ownerId, shared, team });
      setStuff(next);
      setError(undefined);
      setLoading(false);
      setPhotos(await linksTo(next.items.flatMap((i) => listPhoto(i) ?? [])));
    } catch {
      setError('Could not load the things. Pull down to try again.');
    } finally {
      setLoading(false);
    }
  }, [ownerId, shared, team, reloadTeams]);

  // Right after signing in the screen is not told that it has come into view, so the first load does
  // not wait for that.
  const loadedFor = useRef<() => Promise<void>>(undefined);
  useEffect(() => {
    const t = setTimeout(() => {
      if (loadedFor.current === reload) return;
      loadedFor.current = reload;
      void reload();
    }, 0);
    return () => clearTimeout(t);
  }, [reload]);
  // And again after selling or bringing something home from the item screen.
  useFocusEffect(
    useCallback(() => {
      loadedFor.current = reload;
      void reload();
    }, [reload]),
  );

  return {
    items,
    owners,
    photos,
    categories,
    sameWords,
    sorting,
    bins,
    loading,
    error,
    reload,
  };
}
