'use client';
import Link from 'next/link';
import { useState } from 'react';
import {
  aPlace,
  nextName,
  PLACE_IDEAS,
  PLACE_KIND,
  type ChangedKind,
  type MapKind,
  type OwnPlace,
} from '@storage/core';
import { ActionForm, control, danger, Field, plain } from '@/components/action-form';
import { Choice } from '@/components/choice';
import {
  addPlace,
  changeKind,
  makeLabels,
  moveFloor,
  movePlace,
  pickupPlace,
  removePlace,
  renamePlace,
  sharePlace,
} from './actions';

/** A whole new place, such as "Home". */
export function NewPlaceForm({
  ownerId,
  shared,
  team,
}: {
  /** Someone whose team they are on. Left out: in their own account. */
  ownerId?: string;
  /** It starts as the team's. */
  shared: boolean;
  /** Their own team, to choose that here. */
  team?: string;
}) {
  return (
    <ActionForm action={addPlace} submit="Add the place">
      <input type="hidden" name="kind" value="site" />
      {ownerId && <input type="hidden" name="owner_id" value={ownerId} />}
      {!team && shared && <input type="hidden" name="shared" value="yes" />}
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
      {team && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">Whose is it?</legend>
          <Choice
            type="radio"
            name="shared"
            value="no"
            defaultChecked={!shared}
            label="Mine"
            detail="Only you see it, and people you let see everything."
          />
          <Choice
            type="radio"
            name="shared"
            value="yes"
            defaultChecked={shared}
            label={team}
            detail="A shared space. Everyone on the team sees it."
          />
        </fieldset>
      )}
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

/**
 * Into another kind, for one added as the wrong one. One form for all of them, so that it stays on the
 * page after that, to say what happened.
 */
export function KindForm({ id, to }: { id: string; to: ChangedKind[] }) {
  const label = (kind: ChangedKind) => `Change it to ${aPlace(kind)}`;
  const [first, ...rest] = to;
  if (!first) return null;
  return (
    <ActionForm
      action={changeKind}
      submit={label(first)}
      buttonClass={plain}
      extra={rest.map((kind) => (
        // Its value comes after the hidden one, and so replaces it.
        <button key={kind} type="submit" name="kind" value={kind} className={plain}>
          {label(kind)}
        </button>
      ))}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={first} />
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

/** All that is in a place to our storage, or not after all. */
export function PickupForm({
  id,
  name,
  things,
  listed,
  pickupHref,
}: {
  id: string;
  name: string;
  /** How many are in it, and how many of those are on the pickup list. */
  things: number;
  listed: number;
  pickupHref: string;
}) {
  const on = listed < things;
  const all = things === 1 ? 'the thing' : `all ${things} things`;
  return (
    <ActionForm
      action={pickupPlace}
      submit={on ? `Put ${all} in it on the pickup list` : `Take ${all} off the pickup list`}
      buttonClass={plain}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="on" value={on ? 'yes' : 'no'} />
      <p className="text-sm text-muted">
        For our storage. {name} itself stays here, and nothing leaves until a pickup is booked.
        {listed > 0 && (
          <>
            {' '}
            <Link href={pickupHref} className="font-semibold underline">
              See what is on the list
            </Link>
          </>
        )}
      </p>
    </ActionForm>
  );
}

/** Gives it to the team, or takes it back. */
export function ShareForm({
  id,
  name,
  shared,
  team,
}: {
  id: string;
  name: string;
  /** What it is now. */
  shared: boolean;
  team: string;
}) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`self-start ${plain}`}>
        {shared ? 'Make it only mine' : 'Make it a shared space'}
      </button>
    );
  return (
    <ActionForm
      action={sharePlace}
      submit={shared ? 'Yes, only mine' : 'Yes, share it'}
      extra={
        <button type="button" onClick={() => setSure(false)} className={plain}>
          Keep it as it is
        </button>
      }
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="shared" value={shared ? 'no' : 'yes'} />
      <p className="font-semibold">
        {shared ? `Make ${name} only yours?` : `Share ${name} with your team?`}
      </p>
      <p className="text-sm">
        {shared
          ? 'Your team stops seeing it and everything in it, except people you let see everything. What belongs to someone else stays on their own list.'
          : `It belongs to ${team} then, with everything of yours in it. Everyone on the team sees it, and those who manage can change it. Your account still pays for the plan, and money from sales comes to you.`}
      </p>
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
        it, move those first.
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
