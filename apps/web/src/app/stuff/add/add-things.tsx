'use client';
import {
  CAN_ADD,
  count,
  nextName,
  notReady,
  PLACE_KIND,
  placeRows,
  tooMany,
  type HomePlan,
  type MapKind,
  type OwnPlace,
  type PlaceRow,
} from '@storage/core';
import Link from 'next/link';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { control, plain, primary } from '@/components/button-styles';
import { AiQuestion } from '@/components/ai-help';
import { Choice } from '@/components/choice';
import { FormMessage } from '@/components/form-message';
import { PlacePicker } from '@/components/place-picker';
import { useNewThings, type Row } from './use-new-things';

type NewKind = Exclude<MapKind, 'spot'>;
type Made = { id: string; name: string; kind: NewKind; parentId: string | null };
type Saved = { id: string; name: string; things: number };

const box = 'rounded-xl border border-line bg-white p-4';
const title = 'font-display text-xl font-bold';

export function AddThings({
  ai,
  places,
  rows: choices,
  start,
  plan,
  canRoom,
  canPlaces,
  ownerId,
  shared,
  team,
  ownBins,
  isMine,
}: {
  /** Their answer about AI. Null: not asked yet. */
  ai: boolean | null;
  places: OwnPlace[];
  /** The same, for the list to pick from. */
  rows: PlaceRow[];
  /** The place whose page they came from. */
  start?: string;
  plan: HomePlan;
  /** The plan has an area left. */
  canRoom: boolean;
  canPlaces: boolean;
  ownerId: string;
  /** A first place made here belongs to the team. */
  shared: boolean;
  team: string;
  /** Bins in a shared space that are of the one who is signed in. */
  ownBins: string[];
  /** Their own account, so their own plan. */
  isMine: boolean;
}) {
  const list = useNewThings(ai === true);
  const { rows, pending, problem, setProblem } = list;
  const total = rows.length + pending;
  const [chosen, setChosen] = useState(start ?? '');
  /** A new place to make for them. Its id stays, so trying again does not make it twice. */
  const [made, setMade] = useState<Made | undefined>(() =>
    places.length === 0
      ? { id: crypto.randomUUID(), kind: 'site', name: 'Home', parentId: null }
      : undefined,
  );
  const [whoseChosen, setTheirs] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Saved>();
  const done = useRef<HTMLHeadingElement>(null);
  /** The line that was added to type in. */
  const [typing, setTyping] = useState<string>();

  // They said yes to AI with photos already on the list.
  const nameLate = useRef(list.nameLate);
  useEffect(() => {
    nameLate.current = list.nameLate;
  });
  useEffect(() => {
    if (ai) nameLate.current();
  }, [ai]);
  useEffect(() => {
    if (saved) done.current?.focus();
  }, [saved]);

  // Saved with the place, and then something went wrong: it is one of theirs from then on.
  const place =
    places.find((p) => p.id === made?.id) ??
    (made ? undefined : places.find((p) => p.id === chosen));
  const making = place ? undefined : made;
  const target = place ?? making;
  const parent = places.find((p) => p.id === making?.parentId);
  const isShared = making && !making.parentId ? shared : !!(place ?? parent)?.shared;
  const theirs = whoseChosen ?? (!!place && ownBins.includes(place.id));
  const sent = rows.some((r) => r.added);
  const full = tooMany(rows, plan);

  const kindsIn = (p: OwnPlace) =>
    CAN_ADD[p.kind].filter((k): k is NewKind => k !== 'spot' && (k !== 'locker' || canRoom));
  const holders = placeRows(
    places,
    places.filter((p) => kindsIn(p).length > 0),
  );

  function makeIn(p: OwnPlace, kind?: NewKind) {
    const k = kind ?? kindsIn(p)[0]!;
    setMade((was) => ({
      id: was?.id ?? crypto.randomUUID(),
      kind: k,
      name: nextName(places, k),
      parentId: p.id,
    }));
  }

  function startMaking() {
    setProblem(undefined);
    const at =
      place && kindsIn(place).length > 0
        ? place
        : (places.find((p) => p.id === place?.parent_id && kindsIn(p).length > 0) ??
          places.find((p) => p.id === holders[0]?.id));
    if (!at) return;
    makeIn(at);
  }

  async function save() {
    const wrong =
      notReady(rows, pending) ??
      full ??
      (!target
        ? 'Choose where they go.'
        : !target.name.trim()
          ? 'Give the place a name, such as Home.'
          : undefined);
    if (wrong || !target) return setProblem(wrong);
    setSaving(true);
    const things = rows.length;
    const ok = await list.save(
      making ? { ...making, ownerId, shared: isShared } : target.id,
      target.kind === 'bin',
      isShared && theirs,
    );
    setSaving(false);
    if (ok) finish(things);
  }

  function finish(things: number) {
    if (!target) return;
    setSaved({ id: target.id, name: target.name, things });
    // The next ones most likely go there too.
    setChosen(target.id);
    setMade(undefined);
  }

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    // Cleared so that picking the same picture again still counts.
    e.target.value = '';
    if (files.length === 0) return;
    setSaved(undefined);
    files.forEach(list.snap);
  };

  return (
    <div className="mt-4 flex max-w-2xl flex-col gap-6">
      <AiQuestion allowed={ai} />
      {saved && (
        <section aria-labelledby="saved" className="rounded-xl bg-green-tint p-4" role="status">
          <h2 id="saved" ref={done} tabIndex={-1} className={`${title} outline-none`}>
            Saved. {count(saved.things, 'thing')} {saved.things === 1 ? 'is' : 'are'} in{' '}
            {saved.name} now.
          </h2>
          <p className="mt-2">
            <Link href={`/places/${saved.id}`} className="font-semibold underline">
              Open {saved.name}
            </Link>
            , or add more below.
          </p>
        </section>
      )}

      <section aria-labelledby="what" className={box}>
        <h2 id="what" className={title}>
          {total > 0 ? `On the list (${total})` : 'What do you have?'}
        </h2>
        <p className="mt-1 text-muted">
          {ai
            ? 'One photo of each thing. The names fill in by themselves, and you can change them.'
            : 'One photo of each thing, and type its name. Or only the name.'}
        </p>
        {total > 0 && (
          <ul className="mt-4 flex flex-col gap-3">
            {rows.map((row) => (
              <ThingLine
                key={row.id}
                row={row}
                focus={typing === row.id}
                off={saving || !!row.added}
                onName={(name) => list.change(row.id, { title: name })}
                onEnter={() => {
                  setTyping(list.addTyped());
                }}
                onRemove={() => list.remove(row)}
              />
            ))}
            {pending > 0 && (
              <li className="text-muted">Getting {count(pending, 'photo')} ready…</li>
            )}
          </ul>
        )}
        {!sent && (
          <div className="mt-4 flex flex-wrap gap-3">
            <PhotoInput label="Take a photo" camera off={saving} onPick={pick} />
            <PhotoInput label="Choose photos" off={saving} onPick={pick} />
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setSaved(undefined);
                setTyping(list.addTyped());
              }}
              className={plain}
            >
              Type a name
            </button>
          </div>
        )}
        {ai && (
          <p className="mt-3 text-sm text-muted">
            To find the names, the photos go to an AI service (Anthropic). Your name and address do
            not.
          </p>
        )}
      </section>

      {total > 0 && !sent && (
        <section aria-labelledby="where" className={`${box} flex flex-col gap-4`}>
          <h2 id="where" className={title}>
            {total === 1 ? 'Where does it go?' : 'Where do they go?'}
          </h2>
          {making && !making.parentId ? (
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Name of the place
              <input
                value={making.name}
                onChange={(e) => setMade({ ...making, name: e.target.value })}
                maxLength={60}
                autoComplete="off"
                className={`${control} border-field`}
              />
              <span className="font-normal text-muted">
                Start with where they are, such as Home. You can add areas, lockers and bins later.
              </span>
            </label>
          ) : making && parent ? (
            <>
              <PlacePicker
                label="What is the new place in?"
                places={holders}
                value={parent.id}
                onChange={(id) => {
                  const next = places.find((p) => p.id === id);
                  if (!next) return;
                  makeIn(next, kindsIn(next).includes(making.kind) ? making.kind : undefined);
                }}
              />
              <div className="flex flex-wrap gap-3">
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  What is it?
                  <select
                    value={making.kind}
                    onChange={(e) =>
                      makeIn(
                        parent,
                        kindsIn(parent).find((k) => k === e.target.value),
                      )
                    }
                    className={`${control} border-field`}
                  >
                    {kindsIn(parent).map((k) => (
                      <option key={k} value={k}>
                        {PLACE_KIND[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Its name
                  <input
                    value={making.name}
                    onChange={(e) => setMade({ ...making, name: e.target.value })}
                    maxLength={60}
                    autoComplete="off"
                    className={`${control} border-field`}
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => setMade(undefined)}
                className="min-h-11 self-start font-semibold underline"
              >
                Choose from my places instead
              </button>
            </>
          ) : (
            <>
              <PlacePicker
                label="Choose a place"
                places={choices}
                value={place?.id ?? ''}
                onChange={(id) => {
                  setMade(undefined);
                  setChosen(id);
                }}
              />
              {canPlaces && holders.length > 0 && (
                <button
                  type="button"
                  onClick={startMaking}
                  className="min-h-11 self-start font-semibold underline"
                >
                  Put them in a new place
                </button>
              )}
            </>
          )}
          {isShared && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-semibold">Whose are they?</legend>
              <Choice
                type="radio"
                name="whose"
                checked={!theirs}
                onChange={() => setTheirs(false)}
                label={team}
                detail="They belong to all of you."
              />
              <Choice
                type="radio"
                name="whose"
                checked={theirs}
                onChange={() => setTheirs(true)}
                label="Mine"
                detail="The team sees them in here. Only you can change or sell them."
              />
            </fieldset>
          )}
          {full && (
            <p role="alert" className="text-danger">
              {full}{' '}
              {isMine && (
                <Link href="/places/plan" className="font-semibold underline">
                  Get Unlimited
                </Link>
              )}
            </p>
          )}
          {problem && problem !== full && <FormMessage state={{ ok: false, message: problem }} />}
          <button
            type="button"
            disabled={saving || !!full}
            onClick={() => void save()}
            className={`${primary} self-start`}
          >
            {saving ? 'Saving…' : `Save ${count(total, 'thing')}`}
          </button>
        </section>
      )}
      {sent && (
        // Saved, but for some of the photos.
        <div className="flex flex-col gap-3">
          {problem && <FormMessage state={{ ok: false, message: problem }} />}
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={saving} onClick={() => void save()} className={primary}>
              {saving ? 'Sending the photos…' : 'Send the photos again'}
            </button>
            {!saving && (
              <button
                type="button"
                onClick={() => {
                  const things = rows.length;
                  list.leavePhotos();
                  finish(things);
                }}
                className={plain}
              >
                Go on without them
              </button>
            )}
          </div>
        </div>
      )}
      {total === 0 && problem && <FormMessage state={{ ok: false, message: problem }} />}
    </div>
  );
}

function PhotoInput({
  label,
  camera,
  off,
  onPick,
}: {
  label: string;
  /** Opens the camera of a phone. A computer has none to open this way. */
  camera?: boolean;
  off: boolean;
  onPick: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className={camera ? 'hidden pointer-coarse:block' : undefined}>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={!camera}
        capture={camera ? 'environment' : undefined}
        aria-label={camera ? 'From the camera' : 'Photos of your things'}
        className="sr-only"
        tabIndex={-1}
        onChange={onPick}
      />
      <button
        type="button"
        disabled={off}
        onClick={() => input.current?.click()}
        className={camera ? primary : plain}
      >
        {label}
      </button>
    </span>
  );
}

function ThingLine({
  row,
  focus,
  off,
  onName,
  onEnter,
  onRemove,
}: {
  row: Row;
  focus: boolean;
  off: boolean;
  onName: (title: string) => void;
  onEnter: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center gap-3">
      {row.picture && (
        // eslint-disable-next-line @next/next/no-img-element -- only in this browser, not on the server
        <img
          src={row.picture.url}
          alt={row.title ? `Photo of ${row.title}` : 'Photo of this thing'}
          className="size-14 shrink-0 rounded-lg object-cover"
        />
      )}
      <input
        aria-label="Name of the thing"
        value={row.title}
        disabled={off}
        // They asked for this line to type in.
        autoFocus={focus}
        onChange={(e) => onName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (row.title.trim()) onEnter();
        }}
        maxLength={120}
        placeholder={row.naming ? 'Finding its name…' : 'Type its name'}
        autoComplete="off"
        className={`${control} min-w-0 flex-1 border-field`}
      />
      {!off && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Take ${row.title.trim() || 'this'} off the list`}
          className="flex size-11 shrink-0 items-center justify-center text-xl"
        >
          <span aria-hidden>×</span>
        </button>
      )}
    </li>
  );
}
