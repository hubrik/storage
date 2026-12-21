'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { addLocation, deleteLocation, editLocation } from './actions';

type Kind = 'region' | 'site' | 'locker' | 'shelf' | 'bin' | 'spot';

const CHILD_KINDS: Record<Kind, Kind[]> = {
  region: ['site'],
  site: ['locker', 'spot', 'bin'],
  locker: ['shelf', 'spot', 'bin'],
  shelf: ['bin'],
  bin: [],
  spot: [],
};

const input = 'min-h-10 rounded-lg border border-line-strong bg-white px-2 text-sm';
const button =
  'min-h-10 rounded-lg bg-ink px-3 text-sm font-semibold text-white disabled:opacity-60';

/** A region is the top of the tree, so it has no parent to add it from. */
export function AddRegionForm({ first }: { first: boolean }) {
  const [state, add, adding] = useActionState<ActionResult, FormData>(addLocation, null);
  return (
    <form action={add} className="flex flex-wrap items-end gap-2 text-sm">
      <input type="hidden" name="parent_id" value="" />
      <input type="hidden" name="kind" value="region" />
      <input type="hidden" name="zone" value="" />
      <label className="flex flex-col gap-1 font-semibold">
        {first ? 'Name your first region' : 'New region'}
        <input name="name" required maxLength={60} placeholder="Kootenays" className={input} />
      </label>
      <button disabled={adding} className={button}>
        Add region
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function NodeForms({
  id,
  kind,
  name,
  zone,
  isAdmin,
}: {
  id: string;
  kind: Kind;
  name: string;
  zone: string | null;
  isAdmin: boolean;
}) {
  const [addState, add, adding] = useActionState<ActionResult, FormData>(addLocation, null);
  const [editState, edit, editing] = useActionState<ActionResult, FormData>(editLocation, null);
  const [delState, del, deleting] = useActionState<ActionResult, FormData>(deleteLocation, null);
  const childKinds = CHILD_KINDS[kind];

  return (
    <details className="mt-1 text-sm">
      <summary className="inline-block min-h-8 cursor-pointer text-muted underline">
        Edit {name}
      </summary>
      <div className="mt-2 flex flex-col gap-3 rounded-lg border border-line bg-paper p-3">
        <form action={edit} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <label className="flex flex-col gap-1 font-semibold">
            Name
            <input name="name" defaultValue={name} required className={input} />
          </label>
          {kind === 'shelf' && (
            <label className="flex flex-col gap-1 font-semibold">
              Zone
              <select name="zone" defaultValue={zone ?? ''} className={input}>
                <option value="">None</option>
                <option value="front">Front pick shelf</option>
                <option value="back">Back</option>
              </select>
            </label>
          )}
          <button disabled={editing} className={button}>
            Save
          </button>
          <FormMessage state={editState} />
        </form>

        {childKinds.length > 0 && (
          <form action={add} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="parent_id" value={id} />
            <label className="flex flex-col gap-1 font-semibold">
              Add
              <select name="kind" className={input}>
                {childKinds.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-semibold">
              Name
              <input name="name" required placeholder="B-41" className={input} />
            </label>
            <label className="flex flex-col gap-1 font-semibold">
              How many
              <input
                name="count"
                type="number"
                min={1}
                max={100}
                defaultValue={1}
                className={`${input} w-20`}
              />
            </label>
            <input type="hidden" name="zone" value="" />
            <button disabled={adding} className={button}>
              Add
            </button>
            <FormMessage state={addState} />
          </form>
        )}

        {isAdmin && (
          <form action={del} className="flex items-center gap-2">
            <input type="hidden" name="id" value={id} />
            <button
              disabled={deleting}
              className="min-h-10 rounded-lg border border-danger px-3 text-sm font-semibold text-danger"
            >
              Remove {name}
            </button>
            <FormMessage state={delState} />
          </form>
        )}
      </div>
    </details>
  );
}
