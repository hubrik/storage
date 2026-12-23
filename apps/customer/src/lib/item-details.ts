// An item's name, notes, category, brand and model, saved as they are typed so that nothing on the screen can lose them.
import { setMyItemKind, updateMyItem, type MyItem } from '@storage/api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { plainError } from './plain-error';
import { supabase } from './supabase';

type Details = {
  title: string;
  description: string;
  category: string | null;
  brand: string;
  model: string;
};
const EMPTY: Details = { title: '', description: '', category: null, brand: '', model: '' };
const PAUSE_MS = 800;

export function useItemDetails(id: string) {
  const [draft, setDraft] = useState(EMPTY);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string>();
  const latest = useRef(EMPTY);
  const saved = useRef(EMPTY);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());

  /** Take the item as loaded. */
  const start = useCallback((item: MyItem) => {
    const next = {
      title: item.title ?? '',
      description: item.description ?? '',
      category: item.category,
      brand: item.brand ?? '',
      model: item.model ?? '',
    };
    latest.current = next;
    saved.current = next;
    setDraft(next);
  }, []);

  /** Save now if anything changed. One save at a time, so an older one cannot land last. */
  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    const run = queue.current
      .catch(() => undefined)
      .then(async () => {
        // An emptied name keeps the old one.
        const next = {
          title: latest.current.title.trim() || saved.current.title,
          description: latest.current.description.trim(),
          category: latest.current.category,
          brand: latest.current.brand.trim(),
          model: latest.current.model.trim(),
        };
        const was = saved.current;
        const words = next.title !== was.title || next.description !== was.description;
        const kind =
          next.category !== was.category || next.brand !== was.brand || next.model !== was.model;
        if (!words && !kind) return;
        setError(undefined);
        try {
          setStatus('saving');
          // Apart, because a thing without a name can still be given a category.
          if (kind) {
            await setMyItemKind(supabase, id, next);
            const { category, brand, model } = next;
            saved.current = { ...saved.current, category, brand, model };
          }
          if (words) {
            if (!next.title) throw new Error('Give it a name, so we can save your notes.');
            await updateMyItem(supabase, id, next);
            saved.current = next;
          }
          setStatus('saved');
        } catch (e) {
          setStatus('idle');
          setError(plainError(e, 'Your changes are not saved yet.'));
          throw e;
        }
      });
    queue.current = run;
    return run;
  }, [id]);

  const change = useCallback(
    (part: Partial<Details>) => {
      latest.current = { ...latest.current, ...part };
      setDraft(latest.current);
      setStatus('idle');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush().catch(() => undefined), PAUSE_MS);
    },
    [flush],
  );

  /** Leaving the name empty puts the old one back. */
  const leaveTitle = useCallback(() => {
    if (!latest.current.title.trim() && saved.current.title) change({ title: saved.current.title });
  }, [change]);

  const discard = useCallback(() => {
    clearTimeout(timer.current);
    latest.current = saved.current;
  }, []);

  // Swiping the screen away saves too.
  useEffect(() => () => void flush().catch(() => undefined), [flush]);

  return { ...draft, status, error, start, change, leaveTitle, flush, discard };
}
