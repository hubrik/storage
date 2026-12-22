// The offline queue: scans and photos wait here and are sent, in order, when there is signal.
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import {
  discardEntry,
  drainQueue,
  enqueue,
  queueSchema,
  queueSummary,
  retryEntry,
  type QueueEntry,
  type QueueOp,
} from '@storage/core';
import { sendQueueOp } from '@storage/api';
import * as Crypto from 'expo-crypto';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { forgetPhoto, readPhoto } from './photos';
import { supabase } from './supabase';

const STORAGE_KEY = 'storage.staff.queue.v1';
const RETRY_MS = 15_000;

type QueueState = {
  entries: QueueEntry[];
  waiting: number;
  failed: number;
  online: boolean;
  syncing: boolean;
  lastError?: string;
  add: (op: QueueOp) => void;
  syncNow: () => void;
  retry: (id: string) => void;
  discard: (id: string) => void;
};

const QueueContext = createContext<QueueState | null>(null);

export function QueueProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastError, setLastError] = useState<string>();
  const entriesRef = useRef<QueueEntry[]>([]);
  const running = useRef(false);

  const save = useCallback((next: QueueEntry[]) => {
    entriesRef.current = next;
    setEntries(next);
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
      const parsed = queueSchema.safeParse(raw ? JSON.parse(raw) : []);
      save(parsed.success ? parsed.data : []);
      setLoaded(true);
    });
  }, [save]);

  const drain = useCallback(async () => {
    if (running.current || !loaded) return;
    if (!entriesRef.current.some((e) => !e.failed)) return;
    running.current = true;
    setSyncing(true);
    try {
      const snapshot = entriesRef.current;
      const report = await drainQueue(snapshot, async (op) => {
        const result = await sendQueueOp(supabase, op, readPhoto);
        if (result.ok && op.kind === 'photo') forgetPhoto(op.uri);
        return result;
      });
      // Entries added while sending go to the back of the line.
      const startIds = new Set(snapshot.map((e) => e.id));
      const added = entriesRef.current.filter((e) => !startIds.has(e.id));
      save([...report.queue, ...added]);
      setLastError(report.stoppedBy);
    } finally {
      running.current = false;
      setSyncing(false);
    }
  }, [loaded, save]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const isOnline = state.isConnected !== false && state.isInternetReachable !== false;
      setOnline(isOnline);
      if (isOnline) void drain();
    });
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') void drain();
    });
    const timer = setInterval(() => void drain(), RETRY_MS);
    return () => {
      unsubscribe();
      appState.remove();
      clearInterval(timer);
    };
  }, [drain]);

  const value = useMemo<QueueState>(() => {
    const summary = queueSummary(entries);
    return {
      entries,
      ...summary,
      online,
      syncing,
      lastError,
      add: (op) => {
        save(enqueue(entriesRef.current, Crypto.randomUUID(), op));
        void drain();
      },
      syncNow: () => void drain(),
      retry: (id) => {
        save(retryEntry(entriesRef.current, id));
        void drain();
      },
      discard: (id) => {
        const entry = entriesRef.current.find((e) => e.id === id);
        if (entry?.op.kind === 'photo') forgetPhoto(entry.op.uri);
        save(discardEntry(entriesRef.current, id));
      },
    };
  }, [entries, online, syncing, lastError, save, drain]);

  return <QueueContext.Provider value={value}>{children}</QueueContext.Provider>;
}

export function useQueue(): QueueState {
  const value = useContext(QueueContext);
  if (!value) throw new Error('useQueue needs QueueProvider');
  return value;
}
