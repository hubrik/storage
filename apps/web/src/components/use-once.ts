'use client';
import { useRef } from 'react';
import type { ActionResult } from './form-message';

/** Adds one id for this form, so that a second try after a lost answer does not do it twice. */
export function useOnce(
  action: (prev: ActionResult, form: FormData) => Promise<ActionResult>,
  name = 'visit',
) {
  const id = useRef<string>(undefined);
  return async (prev: ActionResult, form: FormData) => {
    id.current ??= crypto.randomUUID();
    form.set(name, id.current);
    const result = await action(prev, form);
    // What comes next is another one.
    if (result?.ok) id.current = undefined;
    return result;
  };
}
