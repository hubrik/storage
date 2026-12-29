// Things snapped at the unit: check them, then add them all to one bin, shelf or floor spot at once.
import { ActionError, listPickupPhoto } from '@storage/api';
import { changeThing, splitForBin, type ContainerKind } from '@storage/core';
import { useState } from 'react';
import type { PhotoRow } from '@/components/photo-list-row';
import { useQueue } from './queue';
import { useKeptPhotos, useSnaps } from './snaps';
import { supabase } from './supabase';

/** A labelled place, and whose things go in it. */
export type Into = {
  code: string;
  kind: ContainerKind;
  ownerId: string;
  /** By row: its own label. On a shelf every thing has one. */
  labels?: Record<string, string>;
};

/** @param ownerId Whose things these are. While nobody knows, no photo goes to the AI. */
export function useBinList(ownerId: string | undefined) {
  const [rows, setRows] = useState<PhotoRow[]>([]);
  const [problem, setProblem] = useState<string>();
  const queue = useQueue();
  const kept = useKeptPhotos();
  const snaps = useSnaps({
    kept,
    setRows,
    setProblem,
    ask: async (photo) => {
      if (!ownerId)
        throw new ActionError('Type the names. AI may only help once you know whose they are.');
      return listPickupPhoto(supabase, {
        pickupId: null,
        ownerId,
        photo: photo.base64,
        width: photo.width,
        height: photo.height,
        listed: [],
        one: true,
      });
    },
  });
  const { bin, own } = splitForBin(rows);

  const change = (id: string, to: Partial<PhotoRow>) =>
    setRows((have) => have.map((r) => (r.id === id ? changeThing(r, to) : r)));

  /** Everything ticked that fits goes in, through the queue. Returns how many. */
  function addAll({ code, kind, ownerId, labels }: Into): number {
    const fits = kind === 'bin' ? bin : [...bin, ...own];
    const going = new Set(fits.map((r) => r.id));
    snaps.settle(going);
    for (const row of fits) {
      queue.add({
        kind: 'intake',
        itemId: row.id,
        containerCode: code,
        ownerId,
        size: row.size,
        title: row.title.trim(),
        brand: row.brand || undefined,
        model: row.model || undefined,
        estimate: row.estimate,
        replacement: row.replacement,
        sorted: row.sorted,
        itemLabelCode: labels?.[row.id],
      });
      if (!row.picture) continue;
      kept.handOver(row.picture.uri);
      queue.add({
        kind: 'photo',
        itemId: row.id,
        photoId: row.picture.id,
        uri: row.picture.uri,
      });
    }
    setRows((have) => have.filter((r) => !going.has(r.id)));
    snaps.startOver();
    return going.size;
  }

  return { rows, bin, own, problem, ...snaps, change, addAll };
}
