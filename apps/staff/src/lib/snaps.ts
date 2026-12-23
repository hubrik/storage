// Photos of single things, taken one after another. Each becomes a row at once and gets its name
// while the next is taken. Used at a customer's door and at the unit.
import { ActionError, type PickupList } from '@storage/api';
import { nameThing, ONE_THING_EDGE } from '@storage/core';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { PhotoRow } from '@/components/photo-list-row';
import { forgetPhoto, keepListPhoto, type ListPhoto } from './photos';

export type Shot = { uri: string; width: number; height: number };

/** How many photos of single things are read at the same time. */
const NAMING_AT_ONCE = 3;

/** Photo files on the phone that nothing has sent yet. They go when the screen does. */
export function useKeptPhotos() {
  const files = useRef(new Set<string>());
  const gone = useRef(false);
  useEffect(() => {
    const mine = files.current;
    gone.current = false;
    return () => {
      gone.current = true;
      mine.forEach(forgetPhoto);
    };
  }, []);
  const [kept] = useState(() => ({
    gone: () => gone.current,
    /** False, and the file is deleted, when the screen is already gone. */
    keep: (uri: string) => {
      if (gone.current) forgetPhoto(uri);
      else files.current.add(uri);
      return !gone.current;
    },
    /** The queue has it now, and deletes it once it is sent. */
    handOver: (uri: string) => {
      files.current.delete(uri);
    },
    drop: (uri: string) => {
      files.current.delete(uri);
      forgetPhoto(uri);
    },
  }));
  return kept;
}

export function useSnaps({
  ask,
  kept,
  setRows,
  setProblem,
}: {
  /** Ask what is in one photo of one thing. */
  ask: (photo: ListPhoto) => Promise<PickupList>;
  kept: ReturnType<typeof useKeptPhotos>;
  setRows: Dispatch<SetStateAction<PhotoRow[]>>;
  setProblem: (problem?: string) => void;
}) {
  /** Counts at once; the rows follow. */
  const [snapped, setSnapped] = useState(0);
  const snaps = useRef<{ row: string; photo: ListPhoto }[]>([]);
  /** Shrunk one at a time, in order, so the phone never holds many big photos. */
  const shrinking = useRef<Promise<void>>(Promise.resolve());
  /** Snaps with no name yet, by row. Kept after a failure, to try again. */
  const unread = useRef(new Map<string, ListPhoto>());
  const waiting = useRef<string[]>([]);
  const naming = useRef(0);

  const change = (id: string, to: Partial<PhotoRow>) =>
    setRows((have) => have.map((r) => (r.id === id ? { ...r, ...to } : r)));

  /** One photo of one thing. Returns at once, so the next can be taken while this one is read. */
  function snap(shot: Shot) {
    setProblem(undefined);
    setSnapped((n) => n + 1);
    shrinking.current = shrinking.current.then(async () => {
      if (kept.gone()) return;
      try {
        const photo = await keepListPhoto(
          shot.uri,
          Crypto.randomUUID(),
          shot.width,
          shot.height,
          ONE_THING_EDGE,
        );
        if (!kept.keep(photo.uri)) return;
        const id = Crypto.randomUUID();
        snaps.current.push({ row: id, photo });
        unread.current.set(id, photo);
        const picture = { id: photo.id, uri: photo.uri };
        setRows((have) => [
          ...have,
          { id, title: '', size: 'medium', taking: true, naming: true, picture },
        ]);
        waiting.current.push(id);
        nameNext();
      } catch {
        setSnapped((n) => Math.max(0, n - 1));
        setProblem('One photo did not save. Take it again.');
      }
    });
  }

  /** Take back the last snap, also when it is still being saved. */
  function undoSnap() {
    setSnapped((n) => Math.max(0, n - 1));
    shrinking.current = shrinking.current.then(() => {
      const last = snaps.current.pop();
      if (!last) return;
      unread.current.delete(last.row);
      kept.drop(last.photo.uri);
      // By its picture: the row takes the id of its line on the booking once it has a name.
      setRows((have) => have.filter((r) => r.picture?.id !== last.photo.id));
    });
  }

  function nameNext() {
    while (!kept.gone() && naming.current < NAMING_AT_ONCE && waiting.current.length > 0) {
      const id = waiting.current.shift()!;
      naming.current += 1;
      void nameOne(id).finally(() => {
        naming.current -= 1;
        nameNext();
      });
    }
  }

  async function nameOne(id: string) {
    const photo = unread.current.get(id);
    if (!photo) return;
    try {
      const found = (await ask(photo)).things[0];
      if (!found) throw new ActionError('One photo could not be read.');
      unread.current.delete(id);
      setRows((have) => nameThing(have, id, found));
    } catch (e) {
      // Taken back or packed meanwhile: nobody is waiting for this name.
      if (kept.gone() || !unread.current.has(id)) return;
      change(id, { naming: false, nameless: true });
      setProblem(e instanceof ActionError ? e.message : 'Some things have no name yet.');
    }
  }

  function nameAgain(id: string) {
    setProblem(undefined);
    change(id, { naming: true, nameless: false });
    waiting.current.push(id);
    nameNext();
  }

  /** These are going in under the names they have now. */
  function settle(ids: ReadonlySet<string>) {
    ids.forEach((id) => unread.current.delete(id));
    setRows((have) => have.map((r) => (ids.has(r.id) ? { ...r, naming: false } : r)));
  }

  /** Start counting again: what was snapped so far is in a bin. */
  function startOver() {
    snaps.current = [];
    setSnapped(0);
  }

  return { snapped, snap, undoSnap, nameAgain, settle, startOver };
}
