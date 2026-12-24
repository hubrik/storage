// The list for one pickup, made from photos of everything: ask for it, check it, load the bin.
import { ActionError, listPickupPhoto, sendQueueOp } from '@storage/api';
import { assignIds, cropFor, nameThing, ONE_THING_EDGE, splitForBin } from '@storage/core';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import type { PhotoRow } from '@/components/photo-list-row';
import { cutPhoto, forgetPhoto, keepListPhoto, readPhoto, type ListPhoto } from './photos';
import { useQueue } from './queue';
import { rememberLoad, type LoadBin, type Stop } from './stops';
import { supabase } from './supabase';

export type Shot = { uri: string; width: number; height: number };

/** How long to wait for an answer about the bin before leaving it to the queue. */
const LOAD_WAIT_MS = 12_000;

/** How many photos of single things are read at the same time. */
const NAMING_AT_ONCE = 3;

/** With `only`, the list starts as what is on the booking, with just that thing ticked. */
export function usePhotoList(stop: Stop | undefined, only?: string) {
  const [rows, setRows] = useState<PhotoRow[]>(() =>
    only ? bookedRows([]).map((r) => ({ ...r, taking: r.id === only })) : [],
  );
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string>();
  const queue = useQueue();
  /** The last whole photo: the picture for anything typed in. */
  const whole = useRef<ListPhoto | null>(null);
  /** Files on the phone that nothing has sent yet. */
  const files = useRef(new Set<string>());
  const run = useRef(0);
  const gone = useRef(false);
  /** Things snapped one by one since the last bin. Counts at once; their rows follow. */
  const [snapped, setSnapped] = useState(0);
  const snaps = useRef<{ row: string; photo: ListPhoto }[]>([]);
  /** Snaps are shrunk one at a time, in order, so the phone never holds many big photos. */
  const shrinking = useRef<Promise<void>>(Promise.resolve());
  /** Snaps with no name yet, by row. Kept after a failure, to try again. */
  const unread = useRef(new Map<string, ListPhoto>());
  const waiting = useRef<string[]>([]);
  const naming = useRef(0);

  useEffect(() => {
    const mine = files.current;
    gone.current = false;
    return () => {
      gone.current = true;
      run.current = -1;
      mine.forEach(forgetPhoto);
    };
  }, []);

  /** What the customer booked and nobody has picked up, as a list to start typing from. */
  function bookedRows(have: readonly PhotoRow[]): PhotoRow[] {
    return (stop?.things ?? [])
      .filter((t) => !t.scanned && !have.some((r) => r.id === t.id))
      .map((t) => ({
        id: t.id,
        title: t.title,
        size: (t.size as PhotoRow['size'] | null) ?? 'medium',
        brand: t.brand,
        model: t.model,
        taking: true,
      }));
  }

  function typeInstead(why?: string) {
    run.current += 1;
    setReading(false);
    setProblem(why);
    setRows((have) => (have.length ? have : bookedRows(have)));
  }

  async function read(shot: Shot) {
    if (!stop) return;
    const mine = ++run.current;
    const current = () => run.current === mine;
    setProblem(undefined);
    setReading(true);
    try {
      const photo = await keepListPhoto(shot.uri, Crypto.randomUUID(), shot.width, shot.height);
      files.current.add(photo.uri);
      whole.current = photo;
      const { things } = await listPickupPhoto(supabase, {
        pickupId: stop.id,
        photo: photo.base64,
        width: photo.width,
        height: photo.height,
        listed: [
          ...rows.map((r) => r.title),
          ...stop.things.filter((t) => t.scanned).map((t) => t.title),
        ].filter(Boolean),
      });
      if (!current()) return;
      const found: PhotoRow[] = [];
      for (const t of assignIds(things, new Set(rows.map((r) => r.id)), Crypto.randomUUID)) {
        const id = Crypto.randomUUID();
        const crop = t.box && cropFor(t.box, photo);
        const picture = crop ? { id, uri: await cutPhoto(photo.uri, id, crop) } : undefined;
        if (picture) files.current.add(picture.uri);
        found.push({
          id: t.id,
          title: t.title,
          size: t.size,
          taking: t.sure,
          picture,
          brand: t.brand ?? undefined,
          model: t.model ?? undefined,
          maybe: { brand: t.maybe_brand ?? undefined, model: t.maybe_model ?? undefined },
        });
      }
      if (!current()) return;
      if (found.length === 0) {
        typeInstead('Nothing new found in that photo. Take another, or type the list.');
        return;
      }
      setRows((have) => [...have, ...found]);
      setReading(false);
    } catch (e) {
      if (current())
        typeInstead(e instanceof ActionError ? e.message : 'The photo did not save. Try again.');
    }
  }

  const change = (id: string, to: Partial<PhotoRow>) =>
    setRows((have) => have.map((r) => (r.id === id ? { ...r, ...to } : r)));

  /** One photo of one thing. Returns at once, so the next can be taken while this one is read. */
  function snap(shot: Shot) {
    if (!stop) return;
    setProblem(undefined);
    setSnapped((n) => n + 1);
    shrinking.current = shrinking.current.then(async () => {
      if (gone.current) return;
      try {
        const photo = await keepListPhoto(
          shot.uri,
          Crypto.randomUUID(),
          shot.width,
          shot.height,
          ONE_THING_EDGE,
        );
        if (gone.current) {
          forgetPhoto(photo.uri);
          return;
        }
        files.current.add(photo.uri);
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
      files.current.delete(last.photo.uri);
      forgetPhoto(last.photo.uri);
      // By its picture: the row takes the id of its line on the booking once it has a name.
      setRows((have) => have.filter((r) => r.picture?.id !== last.photo.id));
    });
  }

  function nameNext() {
    while (!gone.current && naming.current < NAMING_AT_ONCE && waiting.current.length > 0) {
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
    if (!photo || !stop) return;
    try {
      const { things } = await listPickupPhoto(supabase, {
        pickupId: stop.id,
        photo: photo.base64,
        width: photo.width,
        height: photo.height,
        listed: [],
        one: true,
      });
      const found = things[0];
      if (!found) throw new ActionError('One photo could not be read.');
      unread.current.delete(id);
      setRows((have) => nameThing(have, id, found));
    } catch (e) {
      // Taken back or packed meanwhile: nobody is waiting for this name.
      if (gone.current || !unread.current.has(id)) return;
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

  const tickAll = (taking: boolean) => setRows((have) => have.map((r) => ({ ...r, taking })));

  const add = (title: string) =>
    setRows((have) => [
      ...have,
      { id: Crypto.randomUUID(), title: title.trim(), size: 'medium', taking: true },
    ]);

  // A thing labelled on its own is on the stop now, so it is done here.
  const open = rows.filter((r) => !stop?.things.some((t) => t.id === r.id && t.scanned));
  const { bin, own } = splitForBin(open);

  /**
   * Put the ticked things in the scanned bin. The server answers now when there is signal, so a
   * wrong bin is caught at the door; otherwise it waits in the queue. Returns why it was refused.
   */
  async function load(op: LoadBin): Promise<string | null> {
    // These go in under the names they have now.
    const going = new Set(bin.map((r) => r.id));
    going.forEach((id) => unread.current.delete(id));
    setRows((have) => have.map((r) => (going.has(r.id) ? { ...r, naming: false } : r)));
    const waited = new Promise<null>((resolve) => setTimeout(() => resolve(null), LOAD_WAIT_MS));
    const result = await Promise.race([sendQueueOp(supabase, op, readPhoto), waited]);
    if (result && !result.ok && !result.retry) return result.error;
    if (!result?.ok) queue.add(op);
    await rememberLoad(op);
    snaps.current = [];
    setSnapped(0);
    for (const row of bin) {
      let picture = row.picture;
      if (!picture && whole.current) {
        const id = Crypto.randomUUID();
        picture = { id, uri: await cutPhoto(whole.current.uri, id, null) };
      }
      if (!picture) continue;
      files.current.delete(picture.uri);
      queue.add({
        kind: 'photo',
        photoId: picture.id,
        itemId: row.id,
        uri: picture.uri,
        photoKind: 'door_verification',
      });
    }
    return null;
  }

  return {
    rows: open,
    bin,
    own,
    reading,
    problem,
    snapped,
    read,
    snap,
    undoSnap,
    nameAgain,
    typeInstead,
    change,
    tickAll,
    add,
    load,
  };
}
