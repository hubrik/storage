// Things to add, from one photo each. A photo is a line on the list at once, and gets its name while
// the next one is taken. Nothing is saved until the person says so.
import {
  ActionError,
  addMyPhoto,
  addOwnThings,
  listPickupPhoto,
  type NewThing,
} from '@storage/api';
import {
  count,
  listPhotoSize,
  nameThing,
  ONE_THING_EDGE,
  thingsLeft,
  type HomePlan,
  type ListedThing,
} from '@storage/core';
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useRef, useState } from 'react';
import { plainError } from './plain-error';
import { supabase } from './supabase';

export type Shot = { uri: string; width: number; height: number };
type Picture = Shot & { base64: string };
export type Row = ListedThing & {
  picture?: Picture;
  /** Its photo was not read, so a person types the name. */
  nameless?: boolean;
  /** On the list already: only its photo still has to be sent. */
  added?: boolean;
};

/** How many photos are read at the same time. */
const NAMING_AT_ONCE = 3;
/** Between reading a photo and the row that waits for its name. */
const WAITING = { size: 'medium', taking: true } as const;

/** Why the list cannot be saved yet. */
export function notReady(rows: readonly Row[], pending: number): string | undefined {
  if (pending > 0 || rows.some((r) => r.naming && !r.title.trim()))
    return 'Some names are still being found. Wait a moment, or type them.';
  if (rows.some((r) => !r.title.trim())) return 'Give each thing a name, or take it off the list.';
}

/** Why the list does not fit in places of their own. */
export function tooMany(rows: readonly Row[], plan: HomePlan | undefined): string | undefined {
  const left = plan ? thingsLeft(plan) : null;
  const adding = rows.filter((r) => !r.added).length;
  if (!plan || left === null || adding <= left) return;
  return left === 0
    ? `The free plan has ${count(plan.free_things, 'thing')}, and they are all used.`
    : `Only ${left} more ${left === 1 ? 'fits' : 'fit'} on the free plan. Take ${adding - left} off this list.`;
}

async function shrink(shot: Shot): Promise<Picture> {
  const context = ImageManipulator.manipulate(shot.uri);
  context.resize(listPhotoSize(shot.width, shot.height, ONE_THING_EDGE));
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.7, format: SaveFormat.JPEG, base64: true });
  return {
    uri: saved.uri,
    width: saved.width,
    height: saved.height,
    // A browser gives the whole data address; the server wants what comes after the comma.
    base64: (saved.base64 ?? '').replace(/^data:[^,]*,/, ''),
  };
}

/** Photos are only read once the person said yes to AI. Until then they type the names. */
export function useSnaps(mayRead: boolean) {
  const [rows, setRows] = useState<Row[]>([]);
  const [problem, setProblem] = useState<string>();
  /** Shrunk one at a time, so the phone never holds many big photos. */
  const shrinking = useRef<Promise<void>>(Promise.resolve());
  const [pending, setPending] = useState(0);
  const waiting = useRef<{ id: string; picture: Picture }[]>([]);
  const naming = useRef(0);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const change = (id: string, to: Partial<Row>) =>
    setRows((have) => have.map((r) => (r.id === id ? { ...r, ...to } : r)));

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

  async function nameOne(id: string, { base64, width, height }: Picture) {
    try {
      const { things } = await listPickupPhoto(supabase, {
        pickupId: null,
        photo: base64,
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
      setProblem(plainError(e, 'Some things have no name yet. Type them.'));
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
  function snap(shot: Shot) {
    setProblem(undefined);
    setPending((n) => n + 1);
    shrinking.current = shrinking.current.then(async () => {
      try {
        const picture = await shrink(shot);
        if (gone.current) return;
        const id = Crypto.randomUUID();
        setRows((have) => [
          ...have,
          { ...WAITING, id, title: '', naming: mayRead, nameless: !mayRead, picture },
        ]);
        if (!mayRead) return;
        waiting.current.push({ id, picture });
        nameNext();
      } catch {
        setProblem('One photo did not save. Take it again.');
      } finally {
        setPending((n) => n - 1);
      }
    });
  }

  /** One without a photo. */
  const addTyped = () =>
    setRows((have) => [...have, { ...WAITING, id: Crypto.randomUUID(), title: '' }]);

  const remove = (id: string) => {
    waiting.current = waiting.current.filter((w) => w.id !== id);
    setRows((have) => have.filter((r) => r.id !== id));
  };

  /**
   * Put everything on the list, then send the photos. `own`: theirs, in a shared space. Trying again after a failure adds nothing twice.
   * True when all of it is done.
   */
  async function save(placeId: string, inBin: boolean, own = false): Promise<boolean> {
    setProblem(undefined);
    const all = rows;
    const fresh = all.filter((r) => !r.added);
    const thing = (r: Row): NewThing => ({
      id: r.id,
      title: r.title.trim(),
      // It is in the bin, so it fits, whatever it looked like in the photo.
      size: inBin && r.size === 'oversized' ? 'large' : r.size,
      brand: r.brand,
      model: r.model,
      estimate: r.estimate,
      replacement: r.replacement,
      sorted: r.sorted,
      own,
    });
    try {
      for (let i = 0; i < fresh.length; i += 100)
        await addOwnThings(supabase, placeId, fresh.slice(i, i + 100).map(thing));
    } catch (e) {
      setProblem(plainError(e, 'Could not save. Check your connection and try again.'));
      return false;
    }
    setRows((have) => have.map((r) => ({ ...r, added: true, naming: false })));
    const left = await sendPhotos(all);
    if (left > 0)
      setProblem(
        `Everything is on your list, but ${left === 1 ? 'one photo was' : `${left} photos were`} not sent. Try again.`,
      );
    return left === 0;
  }

  /** Each comes off the list here once its photo is sent. Returns how many were not. */
  async function sendPhotos(all: readonly Row[]): Promise<number> {
    let left = 0;
    for (const r of all) {
      try {
        if (r.picture)
          await addMyPhoto(
            supabase,
            r.id,
            Crypto.randomUUID(),
            await (await fetch(r.picture.uri)).arrayBuffer(),
          );
        setRows((have) => have.filter((h) => h.id !== r.id));
      } catch {
        left += 1;
      }
    }
    return left;
  }

  /** These are booked to come to us: send their photos. Returns how many were not sent. */
  async function booked(ids: readonly string[]): Promise<number> {
    const left = await sendPhotos(rows.filter((r) => ids.includes(r.id)));
    // A photo that was not sent can be added on the page of the pickup.
    setRows((have) => have.filter((r) => !ids.includes(r.id)));
    return left;
  }

  /** What is saved already comes off the list here, without the photos that did not go. */
  const leavePhotos = () => {
    setProblem(undefined);
    setRows((have) => have.filter((r) => !r.added));
  };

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
    booked,
    leavePhotos,
  };
}

export type Snaps = ReturnType<typeof useSnaps>;
