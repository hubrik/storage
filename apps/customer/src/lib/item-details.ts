// What an item is and what buyers read about it, saved as they are typed so that nothing on the screen can lose them.
import {
  setItemCategory,
  setMyInsuranceDetails,
  setMyItemKind,
  setMyReplacementCost,
  setMySaleDetails,
  updateMyItem,
  type MyItem,
  type SaleDetails,
} from '@storage/api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { plainError } from './plain-error';
import { supabase } from './supabase';

type Details = {
  title: string;
  description: string;
  category: string | null;
  kind: string | null;
  brand: string;
  model: string;
  replacementCost: number | null;
  serialNumber: string;
  bought: string | null;
} & SaleDetails;
const EMPTY: Details = {
  title: '',
  description: '',
  category: null,
  kind: null,
  brand: '',
  model: '',
  condition: null,
  conditionNote: '',
  color: '',
  askingPrice: null,
  lowestPrice: null,
  replacementCost: null,
  serialNumber: '',
  bought: null,
};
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
      kind: item.kind,
      brand: item.brand ?? '',
      model: item.model ?? '',
      condition: item.condition,
      conditionNote: item.condition_note ?? '',
      color: item.color ?? '',
      askingPrice: item.list_price,
      lowestPrice: item.floor_price,
      replacementCost: item.replacement_cost,
      serialNumber: item.insurance?.serial_number ?? '',
      bought: item.insurance?.bought_on ?? null,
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
          kind: latest.current.kind,
          brand: latest.current.brand.trim(),
          model: latest.current.model.trim(),
          condition: latest.current.condition,
          conditionNote: latest.current.conditionNote.trim(),
          color: latest.current.color.trim(),
          askingPrice: latest.current.askingPrice,
          lowestPrice: latest.current.lowestPrice,
          replacementCost: latest.current.replacementCost,
          serialNumber: latest.current.serialNumber.trim(),
          bought: latest.current.bought,
        };
        const was = saved.current;
        const words = next.title !== was.title || next.description !== was.description;
        const make =
          next.category !== was.category || next.brand !== was.brand || next.model !== was.model;
        const kind = next.kind !== was.kind;
        const sale =
          next.condition !== was.condition ||
          next.conditionNote !== was.conditionNote ||
          next.color !== was.color ||
          next.askingPrice !== was.askingPrice ||
          next.lowestPrice !== was.lowestPrice;
        const again = next.replacementCost !== was.replacementCost;
        const insurance = next.serialNumber !== was.serialNumber || next.bought !== was.bought;
        if (!words && !make && !kind && !sale && !again && !insurance) return;
        setError(undefined);
        try {
          setStatus('saving');
          // Apart, because a thing without a name can still be given a category.
          if (make) {
            await setMyItemKind(supabase, id, next);
            const { category, brand, model } = next;
            saved.current = { ...saved.current, category, brand, model };
          }
          // After the category, because a kind belongs to one.
          if (kind) {
            await setItemCategory(supabase, id, next.category, next.kind);
            saved.current = { ...saved.current, kind: next.kind };
          }
          if (sale) {
            // An emptied lowest price is emptied.
            await setMySaleDetails(supabase, id, { ...next, lowestPrice: next.lowestPrice ?? 0 });
            const { condition, conditionNote, color, askingPrice, lowestPrice } = next;
            saved.current = {
              ...saved.current,
              condition,
              conditionNote,
              color,
              askingPrice,
              lowestPrice,
            };
          }
          if (again) {
            await setMyReplacementCost(supabase, id, next.replacementCost);
            saved.current = { ...saved.current, replacementCost: next.replacementCost };
          }
          if (insurance) {
            await setMyInsuranceDetails(supabase, id, next);
            const { serialNumber, bought } = next;
            saved.current = { ...saved.current, serialNumber, bought };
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
