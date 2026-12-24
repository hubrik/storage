// Things snapped at the unit for one bin: check them, then add them all to it at once.
import { listPickupPhoto } from '@storage/api';
import { splitForBin } from '@storage/core';
import { useState } from 'react';
import type { PhotoRow } from '@/components/photo-list-row';
import { useQueue } from './queue';
import { useKeptPhotos, useSnaps } from './snaps';
import { supabase } from './supabase';

export function useBinList(ownerId: string, containerCode: string) {
  const [rows, setRows] = useState<PhotoRow[]>([]);
  const [problem, setProblem] = useState<string>();
  const queue = useQueue();
  const kept = useKeptPhotos();
  const snaps = useSnaps({
    kept,
    setRows,
    setProblem,
    ask: (photo) =>
      listPickupPhoto(supabase, {
        pickupId: null,
        photo: photo.base64,
        width: photo.width,
        height: photo.height,
        listed: [],
        one: true,
      }),
  });
  const { bin } = splitForBin(rows);

  const change = (id: string, to: Partial<PhotoRow>) =>
    setRows((have) => have.map((r) => (r.id === id ? { ...r, ...to } : r)));

  /** Everything ticked goes in the bin, through the queue. Returns how many. */
  function addAll(): number {
    const going = new Set(bin.map((r) => r.id));
    snaps.settle(going);
    for (const row of bin) {
      queue.add({
        kind: 'intake',
        itemId: row.id,
        containerCode,
        ownerId,
        size: row.size,
        title: row.title.trim(),
        brand: row.brand || undefined,
        model: row.model || undefined,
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

  return { rows, bin, problem, ...snaps, change, addAll };
}
