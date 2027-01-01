'use client';
// Things at home to another place at home, or on the list for a pickup to our storage.
import { count, rowsWith, type PlaceRow } from '@storage/core';
import Link from 'next/link';
import { startTransition, useState, useTransition } from 'react';
import { plain } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { PlacePicker } from '@/components/place-picker';
import { moveThings, type ThingsMove } from './actions';

export type Movable = {
  id: string;
  name: string;
  /** Too big for a bin. */
  oversized: boolean;
  /** On the pickup list. */
  listed: boolean;
  /** Theirs to send to our storage, not only to move around at home. */
  canSend: boolean;
  /** Such as "Has its own label". */
  note?: string;
};

/** From this many things on, the box to move them stays in view while choosing. */
const LONG_LIST = 10;

export function MoveThings({
  things,
  places,
  list = false,
  canMove,
  pickupHref,
  storage,
}: {
  things: Movable[];
  places: PlaceRow[];
  /** Lists them, to choose which ones move. Otherwise it is about the one thing on the page. */
  list?: boolean;
  /** Someone who may only look sees the list. */
  canMove: boolean;
  pickupHref: string;
  /** Our storage is open to them. */
  storage: boolean;
}) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [to, setTo] = useState('');
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<ActionResult>(null);

  // What has moved away is no longer chosen.
  const chosen = list ? things.filter((t) => ticked.includes(t.id)) : things;
  const tooBig = chosen.some((t) => t.oversized);
  const open = rowsWith(places, (p) => p.allowed && !(p.bin && tooBig));
  const place = open.find((p) => p.id === to);
  const listed = things.filter((t) => t.listed).length;
  const what = chosen.length === 1 ? chosen[0]!.name : count(chosen.length, 'thing');
  const are = chosen.length === 1 ? 'is' : 'are';

  function run(goesTo: ThingsMove['to'], done: string) {
    setMessage(null);
    start(async () => {
      const result = await moveThings({ ids: chosen.map((t) => t.id), to: goesTo });
      // In a transition of its own, so that it shows together with the changed page, not before it.
      startTransition(() => {
        setMessage(result?.ok ? { ok: true, message: done } : result);
        if (!result?.ok) return;
        setTicked([]);
        setTo('');
      });
    });
  }

  return (
    <>
      {/* The box that stays in view cannot leave this, so it never covers the heading above. */}
      <div>
        {list && canMove && things.length > 1 && (
          <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 border-t border-line font-semibold">
            <input
              type="checkbox"
              checked={chosen.length === things.length}
              onChange={(e) => setTicked(e.target.checked ? things.map((t) => t.id) : [])}
              className="size-5"
            />
            Choose all {things.length} things
          </label>
        )}
        {list && (
          <ul className="divide-y divide-line border-t border-line">
            {things.map((t) => (
              <li key={t.id} className="flex items-center gap-3">
                {canMove && (
                  <label className="flex min-h-11 cursor-pointer items-center pr-1">
                    <input
                      type="checkbox"
                      aria-label={`Choose ${t.name}`}
                      checked={ticked.includes(t.id)}
                      onChange={(e) =>
                        setTicked((now) =>
                          e.target.checked ? [...now, t.id] : now.filter((id) => id !== t.id),
                        )
                      }
                      className="size-5"
                    />
                  </label>
                )}
                <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3 py-2">
                  <Link href={`/stuff/${t.id}`} className="break-words underline">
                    {t.name}
                  </Link>
                  <span className="text-sm text-muted">
                    {[t.note, t.listed && 'On the pickup list'].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}

        {canMove && chosen.length > 0 && (
          <div
            role="group"
            aria-label={`Move ${what}`}
            className={`mt-3 flex flex-col gap-4 ${
              list ? 'rounded-lg border border-green bg-green-tint p-4' : ''
            } ${list && things.length >= LONG_LIST ? 'sticky bottom-2' : ''}`}
          >
            {list && <p className="font-semibold">Move {what}</p>}
            {open.length > 0 ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (place) run(place.id, `${what} ${are} now in ${place.line}.`);
                  else setMessage({ ok: false, message: 'Choose where it goes.' });
                }}
                className="flex flex-wrap items-end gap-3"
              >
                <div className="min-w-0 flex-1 basis-48">
                  <PlacePicker
                    label="To another place at home"
                    places={open}
                    value={place?.id ?? ''}
                    onChange={setTo}
                  />
                </div>
                <button type="submit" disabled={busy} className={plain}>
                  Move
                </button>
              </form>
            ) : (
              <p className="text-sm text-muted">There is no other place at home it can go yet.</p>
            )}
            {storage && (
              <div className="flex flex-col items-start gap-1">
                <p className="text-sm font-semibold">To our storage</p>
                {!chosen.every((t) => t.canSend) ? (
                  <p className="text-sm text-muted">Only its owner can send it to our storage.</p>
                ) : chosen.every((t) => t.listed) ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run('stay', `${what} ${are} off the pickup list.`)}
                    className={plain}
                  >
                    Take off the pickup list
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run('pickup', `${what} ${are} on the pickup list.`)}
                    className={plain}
                  >
                    Put on the pickup list
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 empty:hidden">
        <FormMessage state={message} />
      </div>
      {listed > 0 && (
        <p className="mt-3 rounded-lg bg-sale-tint p-3 text-sm">
          {list ? `${count(listed, 'thing')} here ${listed === 1 ? 'is' : 'are'}` : 'It is'} on the
          pickup list, and {listed === 1 ? 'stays' : 'stay'} here until a pickup is booked.{' '}
          <Link href={pickupHref} className="font-semibold underline">
            Go to the pickup
          </Link>
        </p>
      )}
    </>
  );
}
