// The site this phone works at. With one site there is nothing to choose; with several, the
// choice is kept on the phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { listSites, type Site } from '@storage/api';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

const KEY = 'storage.staff.site.v1';

export function useSite() {
  const [sites, setSites] = useState<Site[]>([]);
  const [siteId, setSiteId] = useState<string>();
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [all, kept] = await Promise.all([listSites(supabase), AsyncStorage.getItem(KEY)]);
      setSites(all);
      setSiteId((now) => (all.find((s) => s.id === (now ?? kept)) ?? all[0])?.id);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [reload]);

  const choose = useCallback((id: string) => {
    setSiteId(id);
    void AsyncStorage.setItem(KEY, id);
  }, []);

  return { sites, site: sites.find((s) => s.id === siteId), choose, failed, reload };
}
