// Today's pickups for the driver, kept on the phone so the list still opens with no signal.
// What has been scanned comes from the server and from scans still waiting in the queue.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStops, pickupSchema, type Pickup } from '@storage/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { useQueue } from './queue';
import { supabase } from './supabase';

const KEY = 'storage.staff.stops.v1';
const cacheSchema = z.object({ date: z.string(), stops: z.array(pickupSchema) });

/** Today's date at the unit. */
export function todayAtUnit(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' });
}

export type StopThing = {
  id: string;
  title: string;
  size: string | null;
  scanned: boolean;
  label?: string;
};
export type Stop = Pickup & { things: StopThing[]; scanned: number; signedOff: boolean };

export function useStops(date = todayAtUnit()) {
  const [stops, setStops] = useState<Pickup[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const { entries } = useQueue();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const fresh = await getStops(supabase, date);
      setStops(fresh);
      setOffline(false);
      await AsyncStorage.setItem(KEY, JSON.stringify({ date, stops: fresh }));
    } catch {
      setOffline(true);
      const cached = cacheSchema.safeParse(JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null'));
      if (cached.success && cached.data.date === date) setStops(cached.data.stops);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [reload]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const merged: Stop[] = useMemo(() => {
    return stops.map((stop) => {
      const queuedScans = entries.flatMap((e) =>
        e.op.kind === 'door_scan' && e.op.pickupId === stop.id ? [e.op] : [],
      );
      const signedOffQueued = entries.some(
        (e) => e.op.kind === 'sign_off' && e.op.pickupId === stop.id,
      );
      const things: StopThing[] = stop.pickup_items.map(({ item }) => {
        const queued = queuedScans.find((q) => q.itemId === item.id);
        return {
          id: item.id,
          title: item.title ?? 'Unnamed thing',
          size: item.size_category,
          scanned: item.status !== 'expected' || !!queued,
          label: item.label?.code ?? queued?.labelCode,
        };
      });
      // Things added at the door that the server has not seen yet.
      for (const q of queuedScans) {
        if (!things.some((t) => t.id === q.itemId)) {
          things.push({
            id: q.itemId,
            title: q.title ?? 'Added at the door',
            size: q.size ?? null,
            scanned: true,
            label: q.labelCode,
          });
        }
      }
      return {
        ...stop,
        things,
        scanned: things.filter((t) => t.scanned).length,
        signedOff: stop.status === 'collected' || signedOffQueued,
      };
    });
  }, [stops, entries]);

  return { stops: merged, loading, offline, reload };
}
