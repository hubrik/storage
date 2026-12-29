// The list for one pickup, made from photos of everything: ask for it, check it, load the bin.
import { ActionError, listPickupPhoto, sendQueueOp } from '@storage/api';
import { assignIds, changeThing, cropFor, splitForBin } from '@storage/core';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import type { PhotoRow } from '@/components/photo-list-row';
import { cutPhoto, keepListPhoto, readPhoto, type ListPhoto } from './photos';
import { useQueue } from './queue';
import { useKeptPhotos, useSnaps, type Shot } from './snaps';
import { rememberLoad, type LoadBin, type Stop } from './stops';
import { supabase } from './supabase';

/** How long to wait for an answer about the bin before leaving it to the queue. */
const LOAD_WAIT_MS = 12_000;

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
  const run = useRef(0);
  const kept = useKeptPhotos();
  const snaps = useSnaps({
    kept,
    setRows,
    setProblem,
    ask: async (photo) => {
      if (!stop) return { things: [] };
      return listPickupPhoto(supabase, {
        pickupId: stop.id,
        photo: photo.base64,
        width: photo.width,
        height: photo.height,
        listed: [],
        one: true,
      });
    },
  });

  useEffect(
    () => () => {
      run.current = -1;
    },
    [],
  );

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
      if (!kept.keep(photo.uri)) return;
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
        if (picture && !kept.keep(picture.uri)) return;
        found.push({
          id: t.id,
          title: t.title,
          size: t.size,
          taking: t.sure,
          picture,
          brand: t.brand ?? undefined,
          model: t.model ?? undefined,
          maybe: { brand: t.maybe_brand ?? undefined, model: t.maybe_model ?? undefined },
          estimate: t.estimate ?? undefined,
          replacement: t.replacement ?? undefined,
          sorted: t.sorted ?? undefined,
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
    setRows((have) => have.map((r) => (r.id === id ? changeThing(r, to) : r)));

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
    snaps.settle(going);
    const waited = new Promise<null>((resolve) => setTimeout(() => resolve(null), LOAD_WAIT_MS));
    const result = await Promise.race([sendQueueOp(supabase, op, readPhoto), waited]);
    if (result && !result.ok && !result.retry) return result.error;
    if (!result?.ok) queue.add(op);
    await rememberLoad(op);
    snaps.startOver();
    for (const row of bin) {
      let picture = row.picture;
      if (!picture && whole.current) {
        const id = Crypto.randomUUID();
        picture = { id, uri: await cutPhoto(whole.current.uri, id, null) };
      }
      if (!picture) continue;
      kept.handOver(picture.uri);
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
    ...snaps,
    read,
    typeInstead,
    change,
    tickAll,
    add,
    load,
  };
}
