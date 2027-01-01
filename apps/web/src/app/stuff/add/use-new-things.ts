'use client';
// Things to add, from one photo each, as in the app. A photo is a line on the list at once, and gets its
// name while more are chosen. Nothing is saved until the person says so.
import { ActionError, listPickupPhoto } from '@storage/api';
import { listPhotoSize, nameThing, ONE_THING_EDGE, type NewRow } from '@storage/core';
import { useEffect, useRef, useState } from 'react';
import { sendMyPhoto, shrink } from '@/lib/photos';
import { createClient } from '@/lib/supabase/client';
import { addThings, type NewThings } from './actions';

type Picture = { jpeg: Blob; url: string; width: number; height: number };
export type Row = NewRow & { picture?: Picture };

/** How many photos are read at the same time. */
const NAMING_AT_ONCE = 3;
/** Between reading a photo and the row that waits for its name. */
const WAITING = { size: 'medium', taking: true } as const;

/** What the server wants: without the "data:image/jpeg;base64," in front. */
const base64 = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

const release = (rows: readonly Row[]) =>
  rows.forEach((r) => r.picture && URL.revokeObjectURL(r.picture.url));

/** Photos are only read once the person said yes to AI. Until then they type the names. */
export function useNewThings(mayRead: boolean) {
  const [rows, setRows] = useState<Row[]>([]);
  const [problem, setProblem] = useState<string>();
  /** Shrunk one at a time, so a phone never holds many big photos. */
  const shrinking = useRef<Promise<void>>(Promise.resolve());
  const [pending, setPending] = useState(0);
  const waiting = useRef<{ id: string; picture: Picture }[]>([]);
  const naming = useRef(0);
  const gone = useRef(false);
  const latest = useRef(rows);
  useEffect(() => {
    latest.current = rows;
  }, [rows]);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      release(latest.current);
    };
  }, []);

  const change = (id: string, to: Partial<Row>) =>
    setRows((have) => have.map((r) => (r.id === id ? { ...r, ...to } : r)));

  const drop = (row: Row) => {
    release([row]);
    setRows((have) => have.filter((r) => r.id !== row.id));
  };

  function nameNext() {
    while (!gone.current && naming.current < NAMING_AT_ONCE && waiting.current.length > 0) {
      const next = waiting.current.shift()!;
      naming.current += 1;
      void nameOne(next.id, next.picture).finally(() => {
        naming.current -= 1;
        nameNext();
      });
    }
  }

  async function nameOne(id: string, { jpeg, width, height }: Picture) {
    try {
      const { things } = await listPickupPhoto(createClient(), {
        pickupId: null,
        photo: await base64(jpeg),
        width,
        height,
        listed: [],
        one: true,
      });
      const found = things[0];
      if (!found) throw new ActionError('One photo could not be read. Type its name.');
      setRows((have) => nameThing(have, id, found));
    } catch (e) {
      if (gone.current) return;
      change(id, { naming: false, nameless: true });
      setProblem(e instanceof ActionError ? e.message : 'Some things have no name yet. Type them.');
    }
  }

  /** They said yes to AI with photos already on the list. */
  function nameLate() {
    const late = rows.filter((r) => r.picture && r.nameless && !r.added && !r.title.trim());
    const ids = new Set(late.map((r) => r.id));
    setRows((have) =>
      have.map((r) => (ids.has(r.id) ? { ...r, naming: true, nameless: false } : r)),
    );
    waiting.current.push(...late.map((r) => ({ id: r.id, picture: r.picture! })));
    nameNext();
  }

  /** One photo of one thing. Returns at once, so the next can be taken. */
  function snap(file: File) {
    setProblem(undefined);
    setPending((n) => n + 1);
    shrinking.current = shrinking.current.then(async () => {
      try {
        const small = await shrink(file, (w, h) => listPhotoSize(w, h, ONE_THING_EDGE));
        if (gone.current) return;
        const picture = { ...small, url: URL.createObjectURL(small.jpeg) };
        const id = crypto.randomUUID();
        setRows((have) => [
          ...have,
          { ...WAITING, id, title: '', naming: mayRead, nameless: !mayRead, picture },
        ]);
        if (!mayRead) return;
        waiting.current.push({ id, picture });
        nameNext();
      } catch (e) {
        setProblem(e instanceof Error ? e.message : `Could not read ${file.name}.`);
      } finally {
        setPending((n) => n - 1);
      }
    });
  }

  /** One without a photo. Its id, to start typing in it. */
  function addTyped(): string {
    const id = crypto.randomUUID();
    setRows((have) => [...have, { ...WAITING, id, title: '' }]);
    return id;
  }

  function remove(row: Row) {
    waiting.current = waiting.current.filter((w) => w.id !== row.id);
    drop(row);
  }

  /**
   * Put everything on the list, then send the photos. `own`: theirs, in a shared space.
   * Trying again after a failure adds nothing twice. True when all of it is done.
   */
  async function save(place: NewThings['place'], inBin: boolean, own: boolean): Promise<boolean> {
    setProblem(undefined);
    const fresh = rows.filter((r) => !r.added);
    if (fresh.length > 0) {
      const result = await addThings({
        place,
        things: fresh.map((r) => ({
          id: r.id,
          title: r.title,
          // It is in the bin, so it fits, whatever it looked like in the photo.
          size: inBin && r.size === 'oversized' ? 'large' : r.size,
          brand: r.brand,
          model: r.model,
          estimate: r.estimate,
          replacement: r.replacement,
          sorted: r.sorted,
          own,
        })),
      }).catch(() => null);
      if (!result?.ok) {
        setProblem(result?.message ?? 'Could not save. Check your connection and try again.');
        return false;
      }
    }
    waiting.current = [];
    setRows((have) => have.map((r) => ({ ...r, added: true, naming: false })));
    let left = 0;
    for (const r of rows) {
      try {
        if (r.picture) await sendMyPhoto(r.id, r.picture.jpeg);
        drop(r);
      } catch {
        left += 1;
      }
    }
    if (left > 0)
      setProblem(
        `Everything is on your list, but ${left === 1 ? 'one photo was' : `${left} photos were`} not sent. Try again.`,
      );
    return left === 0;
  }

  /** What is saved already comes off the list here, without the photos that did not go. */
  function leavePhotos() {
    setProblem(undefined);
    release(rows.filter((r) => r.added));
    setRows((have) => have.filter((r) => !r.added));
  }

  return {
    rows,
    pending,
    problem,
    setProblem,
    snap,
    nameLate,
    addTyped,
    change,
    remove,
    save,
    leavePhotos,
  };
}
