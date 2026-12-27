'use client';
import { useState } from 'react';
import {
  aPlace,
  nextName,
  PLACE_IDEAS,
  PLACE_KIND,
  type MapKind,
  type OwnPlace,
} from '@storage/core';
import { ActionForm, control, danger, Field, plain } from '@/components/action-form';
import {
  addPlace,
  changeKind,
  makeLabels,
  moveFloor,
  movePlace,
  removePlace,
  renamePlace,
} from './actions';

/** A whole new place, such as "Home". */
export function NewPlaceForm() {
  return (
    <ActionForm action={addPlace} submit="Add the place">
      <input type="hidden" name="kind" value="site" />
      <Field
        label="Name of the place"
        name="name"
        list="ideas"
        maxLength={60}
        autoComplete="off"
        required
      />
      <datalist id="ideas">
        {PLACE_IDEAS.map((i) => (
          <option key={i} value={i} />
        ))}
      </datalist>
    </ActionForm>
  );
}

/** An area, shelf or bin in a place. The next free name is filled in. */
export function AddInsideForm({
  parentId,
  kinds,
  places,
}: {
  parentId: string;
  kinds: MapKind[];
  places: OwnPlace[];
}) {
  const [chosen, setKind] = useState(kinds[0]!);
  // Adding the last free room takes "Area" off the list.
  const kind = kinds.includes(chosen) ? chosen : kinds[0]!;
  const [typed, setTyped] = useState<string>();
  return (
    <ActionForm action={addPlace} submit={`Add the ${PLACE_KIND[kind].toLowerCase()}`}>
      <input type="hidden" name="parent_id" value={parentId} />
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          What
          <select
            name="kind"
            value={kind}
            onChange={(e) => {
              setKind(kinds.find((k) => k === e.target.value) ?? kind);
              setTyped(undefined);
            }}
            className={control}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {PLACE_KIND[k]}
              </option>
            ))}
          </select>
        </label>
        <Field
          label="Name"
          name="name"
          value={typed ?? nextName(places, kind)}
          onChange={(e) => setTyped(e.target.value)}
          maxLength={60}
          autoComplete="off"
          required
        />
      </div>
    </ActionForm>
  );
}

export function RenameForm({ id, name }: { id: string; name: string }) {
  return (
    <ActionForm action={renamePlace} submit="Save the name" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
      <Field
        key={name}
        label="Name"
        name="name"
        defaultValue={name}
        maxLength={60}
        autoComplete="off"
        required
      />
    </ActionForm>
  );
}

/** One floor up or down. */
export function FloorForm({ id, up }: { id: string; up: boolean }) {
  return (
    <ActionForm
      action={moveFloor}
      submit={up ? 'Move it up a floor' : 'Move it down a floor'}
      buttonClass={plain}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="up" value={up ? 'yes' : 'no'} />
    </ActionForm>
  );
}

/** An area into a floor, or back. It stays on the page after that, to say what happened. */
export function KindForm({ id, to }: { id: string; to: 'floor' | 'locker' }) {
  return (
    <ActionForm action={changeKind} submit={`Change it to ${aPlace(to)}`} buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={to} />
    </ActionForm>
  );
}

export function MoveForm({ id, choices }: { id: string; choices: { id: string; name: string }[] }) {
  return (
    <ActionForm action={movePlace} submit="Move it" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Move it to
        <select name="to" defaultValue="" required className={control}>
          <option value="" disabled>
            Choose
          </option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
    </ActionForm>
  );
}

export function RemoveForm({
  id,
  name,
  parentId,
}: {
  id: string;
  name: string;
  parentId: string | null;
}) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`self-start ${plain}`}>
        Remove {name}
      </button>
    );
  return (
    <ActionForm
      action={removePlace}
      submit={`Yes, remove ${name}`}
      buttonClass={danger}
      extra={
        <button type="button" onClick={() => setSure(false)} className={plain}>
          Keep it
        </button>
      }
    >
      <input type="hidden" name="id" value={id} />
      {parentId && <input type="hidden" name="parent_id" value={parentId} />}
      <p className="text-sm">
        The empty places in it go too, and their labels stop working. If there are still things in
        it, take those out in the app first.
      </p>
    </ActionForm>
  );
}

export function LabelsForm() {
  return (
    <ActionForm action={makeLabels} submit="Make labels">
      <Field
        label="How many"
        name="count"
        type="number"
        min={1}
        max={100}
        defaultValue={30}
        required
      />
    </ActionForm>
  );
}
