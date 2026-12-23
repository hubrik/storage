// Today's pickups for the driver, kept on the phone so the list still opens with no signal.
// What has been scanned comes from the server and from scans still waiting in the queue.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStops, pickupSchema, type Pickup } from '@storage/api';
import { doorScanOpSchema, scannedBy, type QueueOp } from '@storage/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { useQueue } from './queue';
import { supabase } from './supabase';

const KEY = 'storage.staff.stops.v1';
const cacheSchema = z.object({ date: z.string(), stops: z.array(pickupSchema) });

// Every door scan made on this phone today. Once a scan is sent it leaves the queue, and a
// stop list fetched before it arrived would no longer count it; this record keeps it counted.
const SCANS_KEY = 'storage.staff.doorScans.v1';
type DoorScan = Extract<QueueOp, { kind: 'door_scan' }>;
export type LoadBin = Extract<QueueOp, { kind: 'load_bin' }>;
const scansSchema = z.object({ date: z.string(), scans: z.array(doorScanOpSchema) });
const listeners = new Set<() => void>();

async function readScans(date: string): Promise<DoorScan[]> {
  const parsed = scansSchema.safeParse(
    JSON.parse((await AsyncStorage.getItem(SCANS_KEY)) ?? 'null'),
  );
  return parsed.success && parsed.data.date === date ? parsed.data.scans : [];
}

/** Call when a door scan is queued. */
export async function rememberDoorScan(op: DoorScan, date = today()): Promise<void> {
  await rememberScans([op], date);
}

/** Call when a bin is loaded: its things count as scanned, with the bin's label. */
export async function rememberLoad(op: LoadBin, date = today()): Promise<void> {
  await rememberScans(
    op.things.map((t) => ({
      kind: 'door_scan' as const,
      pickupId: op.pickupId,
      itemId: t.id,
      labelCode: op.binCode,
      title: t.title,
      size: t.size,
      brand: t.brand,
      model: t.model,
    })),
    date,
  );
}

/** Call when a refused scan is given up on, or the server turns out not to have it. */
export async function forgetScans(itemIds: readonly string[], date = today()): Promise<void> {
  const scans = await readScans(date);
  const kept = scans.filter((s) => !itemIds.includes(s.itemId));
  if (kept.length === scans.length) return;
  await AsyncStorage.setItem(SCANS_KEY, JSON.stringify({ date, scans: kept }));
  listeners.forEach((l) => l());
}

async function rememberScans(ops: DoorScan[], date: string): Promise<void> {
  const ids = new Set(ops.map((o) => o.itemId));
  const scans = (await readScans(date)).filter((s) => !ids.has(s.itemId));
  await AsyncStorage.setItem(SCANS_KEY, JSON.stringify({ date, scans: [...scans, ...ops] }));
  listeners.forEach((l) => l());
}

/** Today's date where the phone is: a driver is at the site whose pickups they do. */
export function today(): string {
  return new Date().toLocaleDateString('en-CA');
}

export type StopThing = {
  id: string;
  title: string;
  size: string | null;
  brand?: string;
  model?: string;
  scanned: boolean;
  label?: string;
  /** The bin it was packed into, once the server has it. */
  bin?: string;
  /** The server refused its scan, so it does not count until someone fixes it. */
  problem?: 'label' | 'bin';
};
export type Stop = Pickup & {
  things: StopThing[];
  scanned: number;
  signedOff: boolean;
  /** Why the last sign-off was refused. */
  signOffProblem?: string;
};

function refusedThings(op: QueueOp, pickupId: string): StopThing[] {
  if (op.kind === 'door_scan' && op.pickupId === pickupId)
    return [
      {
        id: op.itemId,
        title: op.title ?? 'Added at the door',
        size: op.size ?? null,
        scanned: false,
        problem: 'label',
      },
    ];
  if (op.kind === 'load_bin' && op.pickupId === pickupId)
    return op.things.map((t) => ({ ...t, scanned: false, problem: 'bin' as const }));
  return [];
}

export function useStops(date = today()) {
  const [stops, setStops] = useState<Pickup[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [doneScans, setDoneScans] = useState<DoorScan[]>([]);
  const { entries, now } = useQueue();

  useEffect(() => {
    const refresh = () => void readScans(date).then(setDoneScans);
    refresh();
    listeners.add(refresh);
    return () => {
      listeners.delete(refresh);
    };
  }, [date]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const remembered = await readScans(date);
      const unsent = new Set(now().flatMap((e) => scannedBy(e.op)));
      const fresh = await getStops(supabase, date);
      // Sent before we asked, and the server still does not have it: it was refused and removed.
      const known = new Set(
        fresh.flatMap((s) =>
          s.pickup_items.flatMap(({ item }) => (item.status === 'expected' ? [] : [item.id])),
        ),
      );
      await forgetScans(
        remembered.map((s) => s.itemId).filter((id) => !unsent.has(id) && !known.has(id)),
        date,
      );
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
  }, [date, now]);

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
      const queued = entries.flatMap((e) =>
        e.op.kind === 'door_scan' && e.op.pickupId === stop.id && !e.failed ? [e.op] : [],
      );
      const refused = entries.flatMap((e) => (e.failed ? refusedThings(e.op, stop.id) : []));
      const remembered = doneScans.filter(
        (d) =>
          d.pickupId === stop.id &&
          !queued.some((q) => q.itemId === d.itemId) &&
          !refused.some((r) => r.id === d.itemId),
      );
      const queuedScans = [...queued, ...remembered];
      const signedOffQueued = entries.some(
        (e) => e.op.kind === 'sign_off' && e.op.pickupId === stop.id && !e.failed,
      );
      const signOffRefused = entries.find(
        (e) => e.op.kind === 'sign_off' && e.op.pickupId === stop.id && e.failed,
      );
      const things: StopThing[] = stop.pickup_items.map(({ item, load }) => {
        const queued = queuedScans.find((q) => q.itemId === item.id);
        return {
          id: item.id,
          title: (item.status === 'expected' && queued?.title) || item.title || 'Unnamed thing',
          size: item.size_category,
          brand: item.brand ?? queued?.brand,
          model: item.model ?? queued?.model,
          scanned: item.status !== 'expected' || !!queued,
          label: item.label?.code ?? load?.bin_name ?? queued?.labelCode,
          bin: item.status === 'expected' ? undefined : load?.bin_name,
          problem:
            item.status === 'expected' && !queued
              ? refused.find((r) => r.id === item.id)?.problem
              : undefined,
        };
      });
      for (const r of refused) if (!things.some((t) => t.id === r.id)) things.push(r);
      // Things added at the door that the server has not seen yet.
      for (const q of queuedScans) {
        if (!things.some((t) => t.id === q.itemId)) {
          things.push({
            id: q.itemId,
            title: q.title ?? 'Added at the door',
            size: q.size ?? null,
            brand: q.brand,
            model: q.model,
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
        signOffProblem: stop.status === 'collected' ? undefined : signOffRefused?.lastError,
      };
    });
  }, [stops, entries, doneScans]);

  return { stops: merged, loading, offline, reload };
}
