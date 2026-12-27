import 'server-only';
import { setPlaceSize, type StorageClient } from '@storage/api';
import { parseSize } from '@storage/core';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { errorMessage } from './errors';

const side = z.string().max(20).default('');
const sizeForm = z.object({
  id: z.uuid(),
  kind: z.enum(['site', 'floor', 'locker', 'shelf', 'bin', 'spot']),
  width: side,
  depth: side,
  height: side,
});

/** Save what was typed in the size form of a place. The database checks whose place it is. */
export async function saveTypedSize(db: StorageClient, form: FormData): Promise<ActionResult> {
  const typed = sizeForm.safeParse(Object.fromEntries(form));
  if (!typed.success) return { ok: false, message: 'Check what you typed.' };
  const { id, kind, ...fields } = typed.data;
  const parsed = parseSize(kind, fields);
  if (!parsed.ok) return parsed;
  try {
    await setPlaceSize(db, id, parsed.size);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  return { ok: true, message: 'Size saved.' };
}
