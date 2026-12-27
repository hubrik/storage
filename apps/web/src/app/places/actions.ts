'use server';
import { randomUUID } from 'node:crypto';
import {
  addOwnPlace,
  cancelHomePlan,
  changeOwnPlaceKind,
  listOwnPlaces,
  makeOwnLabels,
  mapPlanSchema,
  moveOwnFloor,
  moveOwnPlace,
  placeNameSchema,
  removeOwnPlace,
  renameOwnPlace,
  saveMap,
  saveShelf,
  shareOwnPlace,
  shelfPlanSchema,
  whosePlace,
  type MapPlan,
  type ShelfPlan,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { saveTypedSize } from '@/lib/place-size';
import { mapHref } from '@/lib/site-map';

type Db = Awaited<ReturnType<typeof requireCustomer>>['supabase'];

/** Checks what was typed, makes the change and shows the places afresh. */
async function change<T extends z.ZodType>(
  schema: T,
  given: unknown,
  run: (db: Db, value: z.infer<T>) => Promise<void>,
): Promise<ActionResult> {
  const { supabase } = await requireCustomer();
  const parsed = schema.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check what you typed.' };
  try {
    await run(supabase, parsed.data);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/places', 'layout');
  return { ok: true };
}

const done = (result: ActionResult, message: string): ActionResult =>
  result?.ok ? { ok: true, message } : result;

const newPlace = z.object({
  name: placeNameSchema,
  kind: z.enum(['site', 'floor', 'locker', 'shelf', 'bin']),
  parent_id: z.uuid().optional(),
  /** For a whole place in the account of someone whose team they are on. */
  owner_id: z.uuid().optional(),
  /** For a whole place: it belongs to the team. */
  shared: z.enum(['yes', 'no']).default('no'),
});

export async function addPlace(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const id = randomUUID();
  let name = '';
  const result = await change(newPlace, Object.fromEntries(form), async (db, p) => {
    name = p.name;
    await addOwnPlace(db, {
      id,
      kind: p.kind,
      name,
      parentId: p.parent_id ?? null,
      ownerId: p.owner_id,
      shared: p.shared === 'yes',
    });
  });
  if (result?.ok && !form.has('parent_id')) redirect(`/places/${id}`);
  return done(result, `${name} is added.`);
}

const aPlace = z.object({ id: z.uuid() });

export async function renamePlace(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return done(
    await change(aPlace.extend({ name: placeNameSchema }), Object.fromEntries(form), (db, p) =>
      renameOwnPlace(db, p.id, p.name),
    ),
    'Saved.',
  );
}

/** Gives a place to the team with everything in it, or takes it back. */
export async function sharePlace(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return done(
    await change(
      aPlace.extend({ shared: z.enum(['yes', 'no']) }),
      Object.fromEntries(form),
      (db, p) => shareOwnPlace(db, p.id, p.shared === 'yes'),
    ),
    'Saved.',
  );
}

export async function savePlaceSize(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireCustomer();
  const result = await saveTypedSize(supabase, form);
  if (result?.ok) revalidatePath('/places', 'layout');
  return result;
}

export async function moveFloor(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return done(
    await change(aPlace.extend({ up: z.enum(['yes', 'no']) }), Object.fromEntries(form), (db, p) =>
      moveOwnFloor(db, p.id, p.up === 'yes'),
    ),
    'Moved.',
  );
}

export async function changeKind(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  let floor = false;
  const result = await change(
    aPlace.extend({ kind: z.enum(['floor', 'locker']) }),
    Object.fromEntries(form),
    async (db, p) => {
      floor = p.kind === 'floor';
      await changeOwnPlaceKind(db, p.id, p.kind);
    },
  );
  return done(
    result,
    floor
      ? 'It is a floor now, with everything in it. It is on top: move it down if it is lower.'
      : 'It is an area now, with everything in it.',
  );
}

export async function movePlace(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return done(
    await change(
      aPlace.extend({ to: z.uuid('Choose where it goes.') }),
      Object.fromEntries(form),
      (db, p) => moveOwnPlace(db, p.id, p.to),
    ),
    'Moved, with everything in it.',
  );
}

export async function removePlace(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const result = await change(aPlace, Object.fromEntries(form), async (db, p) => {
    const whose = await whosePlace(db, p.id);
    // Someone else took it away: that is what was asked for.
    if (whose) await removeOwnPlace(db, await listOwnPlaces(db, whose.owner_id), p.id);
  });
  const parent = z.uuid().safeParse(form.get('parent_id'));
  if (result?.ok) redirect(parent.success ? `/places/${parent.data}` : '/places');
  return result;
}

/** Save where everything in a place or room is, then show it. */
export async function saveOwnMap(plan: MapPlan): Promise<ActionResult> {
  const result = await change(mapPlanSchema, plan, async (db, p) => {
    await saveMap(db, p);
  });
  if (result?.ok) redirect(mapHref(plan.roomId, false, 'own'));
  return result;
}

/** Save a shelf's levels and where its bins are, then show it. */
export async function saveOwnShelf(plan: ShelfPlan): Promise<ActionResult> {
  const result = await change(shelfPlanSchema, plan, async (db, p) => {
    await saveShelf(db, p);
  });
  if (result?.ok) redirect(mapHref(plan.shelfId, false, 'own'));
  return result;
}

export async function makeLabels(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return done(
    await change(
      z.object({
        count: z.coerce
          .number('Type how many.')
          .int()
          .min(1, 'Print between 1 and 100 labels at a time.')
          .max(100, 'Print between 1 and 100 labels at a time.'),
      }),
      Object.fromEntries(form),
      async (db, p) => {
        await makeOwnLabels(db, p.count);
      },
    ),
    'Your new labels are at the top of the list below.',
  );
}

export async function cancelPlan(): Promise<ActionResult> {
  return change(z.null(), null, (db) => cancelHomePlan(db, true));
}

export async function keepPlan(): Promise<ActionResult> {
  return change(z.null(), null, (db) => cancelHomePlan(db, false));
}
