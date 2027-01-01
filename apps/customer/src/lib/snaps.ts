// Things to add, from one photo each. A photo is a line on the list at once, and gets its name while
// the next one is taken. Nothing is saved until the person says so.
import {
  ActionError,
  addMyPhoto,
  addOwnThings,
  listPickupPhoto,
  type NewThing,
} from '@storage/api';
import { listPhotoSize, nameThing, ONE_THING_EDGE, type NewRow } from '@storage/core';
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { plainError } from './plain-error';
import { supabase } from './supabase';

export type Shot = { uri: string; width: number; height: number };
type Picture = Shot & { base64: string };
export type Row = NewRow & { picture?: Picture };

/** How many photos are read at the same time. */
const NAMING_AT_ONCE = 3;
/** So many of so many. */
export type Progress = { done: number; total: number };
/** Between reading a photo and the row that waits for its name. */
const WAITING = { size: 'medium', taking: true } as const;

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
  /** The phone is still handing over photos. With many, or some in iCloud, that can take minutes. */
  const [fetching, setFetching] = useState(0);
  /** Photos that become a line on the list, since there were none left to do. */
  const [adding, setAdding] = useState<Progress>({ done: 0, total: 0 });
  const pending = adding.total - adding.done;
  /** Photos on their way to us, while the list is saved. */
  const [sending, setSending] = useState<Progress>();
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
    setAdding(({ done, total }) =>
      done === total ? { done: 0, total: 1 } : { done, total: total + 1 },
    );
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
        setAdding(({ done, total }) => ({ done: done + 1, total }));
      }
    });
  }

  /** Photos from the phone. The picker closes at once, and only hands them over when it has them all. */
  async function choose(onShot: (shot: Shot) => void = snap) {
    setProblem(undefined);
    setFetching((n) => n + 1);
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        // As they are on the phone: converting each one first is slow.
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      });
      if (!picked.canceled) picked.assets.forEach(onShot);
    } catch {
      // One that cannot be had, such as from iCloud without a signal, and none of them come.
      setProblem(
        'Those photos did not come through, so none were added. Check your connection, or choose fewer at a time.',
      );
    } finally {
      setFetching((n) => n - 1);
    }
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
    let done = 0;
    const total = all.filter((r) => r.picture).length;
    for (const r of all) {
      if (r.picture) setSending({ done: done++, total });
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
    setSending(undefined);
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
    fetching: fetching > 0,
    adding,
    pending,
    sending,
    problem,
    setProblem,
    snap,
    choose,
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
