// Loads all things they can see, their own and those of others, and photo links, and reloads whenever the screen comes into view.
import {
  getBinsToDeliver,
  getSorting,
  listAllStuff,
  listCategories,
  listPhoto,
  listSameWords,
  managedAccounts,
  photoUrls,
  type BinToDeliver,
  type Category,
  type Inventory,
  type MyItem,
  type Sorting,
  type WhoseInList,
} from '@storage/api';
import type { SameWord } from '@storage/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { useTeams } from './teams';

/** An account on which they may change things: their own, or one of someone whose team they are on. */
export type Account = {
  of: Inventory;
  /** How putting things in categories is going. Left out when that could not be read. */
  sorting?: Sorting;
  /** The bins we can bring to the door. */
  bins: BinToDeliver[];
};

export type Stuff = {
  items: MyItem[];
  /** Of the things that are on someone else's account, by their id. */
  owners: Record<string, WhoseInList>;
  /** Links to photos, by path. */
  photos: Record<string, string>;
  categories: Category[];
  sameWords: SameWord[];
  /** Their own is the first. Empty until they are known. */
  accounts: Account[];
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
  const { all, ready, reload: reloadTeams } = useTeams();
  const [{ items, owners }, setStuff] = useState<Pick<Stuff, 'items' | 'owners'>>({
    items: [],
    owners: {},
  });
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [categories, setCategories] = useState<Category[]>([]);
  const [sameWords, setSameWords] = useState<SameWord[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  /** Counts the loads, so that an earlier one that answers late changes nothing. */
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!ready || !all[0].ownerId) return;
    const mine = ++latest.current;
    void reloadTeams();
    // Without these the list still works: no names for kinds, and no words that mean the same.
    listCategories(supabase)
      .then(setCategories)
      .catch(() => undefined);
    listSameWords(supabase)
      .then(setSameWords)
      .catch(() => undefined);
    void Promise.all(
      managedAccounts(all).map(async (of): Promise<Account> => {
        const [sorting, bins] = await Promise.all([
          getSorting(supabase, of.ownerId).catch(() => undefined),
          getBinsToDeliver(supabase, of.ownerId).catch(() => []),
        ]);
        return { of, sorting, bins };
      }),
    ).then((next) => {
      if (mine === latest.current) setAccounts(next);
    });
    try {
      const next = await listAllStuff(supabase, all);
      if (mine !== latest.current) return;
      setStuff(next);
      setError(undefined);
      setLoading(false);
      setPhotos(await linksTo(next.items.flatMap((i) => listPhoto(i) ?? [])));
    } catch {
      if (mine !== latest.current) return;
      setError('Could not load the things. Pull down to try again.');
      setLoading(false);
    }
  }, [all, ready, reloadTeams]);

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
    accounts,
    loading,
    error,
    reload,
  };
}
