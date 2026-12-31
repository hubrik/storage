'use client';
import {
  addOne,
  count,
  countOf,
  lastOf,
  MAX_PICKUP_THINGS,
  namedThings,
  PICKUP_CHOICES,
  SIZE_LABELS,
  type PickupChoice,
  type PickupThing,
} from '@storage/core';
import { useRef, useState, useTransition } from 'react';
import { control, primary } from '@/components/action-form';
import { AgreementTick } from '@/components/agreement-tick';
import { FormMessage } from '@/components/form-message';
import { TimeChoices, type Slot } from '@/components/time-choices';
import { bookADropOff, bookAPickup, keepAtHome } from './actions';

type Site = {
  id: string;
  label: string;
  /** When we come, for a pickup. */
  days: { date: string; label: string }[];
  /** When they can come, for a drop-off. */
  times: Slot[];
  /** " at 601 Front St, Nelson", for a drop-off. */
  at: string;
  /** What it costs, in words. */
  price: string | null;
};
/** What went wrong, shown next to the part it is about. */
type Problem = { at: 'site' | 'day' | 'address' | 'things' | 'agreement' | 'book'; text: string };

const legend = 'font-display text-xl font-bold';
const choice =
  'flex min-h-11 cursor-pointer items-center rounded-full border border-field bg-white px-4 font-semibold has-checked:border-ink has-checked:bg-ink has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-green';
const step =
  'flex size-11 items-center justify-center rounded-full border border-field bg-white text-xl font-semibold disabled:opacity-60';

/** Book by picking: the day and the address, or the time they bring it, and roughly what there is. */
export function BookForm({
  dropOff,
  sites,
  address: lastAddress,
  kept,
  later,
  agreement,
  ownerId,
  of,
  shared,
}: {
  /** They bring it to us. */
  dropOff: boolean;
  sites: Site[];
  address: string;
  /** Things from a cancelled pickup, still to collect, and those listed at home. */
  kept: PickupThing[];
  /** How many more are listed at home than one pickup holds. */
  later: number;
  /** The storage agreement they still have to accept. */
  agreement?: number;
  /** Someone whose team they are on. Left out: for themselves. */
  ownerId?: string;
  /** Whose things to show after it. */
  of?: string;
  /** What is new here belongs to the team. */
  shared?: boolean;
}) {
  const [siteId, setSiteId] = useState(sites.length === 1 ? sites[0]!.id : undefined);
  /** The day we come, or the time they come. */
  const [when, setWhen] = useState<string>();
  const [address, setAddress] = useState(lastAddress);
  const [notes, setNotes] = useState('');
  const [things, setThings] = useState(kept);
  // Taken off the list: not booked, but the first to come back when they want one more after all.
  const [takenOff, setTakenOff] = useState<PickupThing[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [busy, startBooking] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  // One for this form, so that a second try after a lost answer does not book twice.
  const pickupId = useRef<string>(undefined);

  const site = sites.find((s) => s.id === siteId);
  const word = dropOff ? 'drop-off' : 'pickup';
  const full = things.length >= MAX_PICKUP_THINGS;

  const more = (c: PickupChoice) => {
    const id = crypto.randomUUID();
    setThings((now) => addOne(now, c, takenOff, () => id));
  };
  const takeOff = (thing: PickupThing | undefined) => {
    if (!thing) return;
    setTakenOff((now) => [...now.filter((t) => t.id !== thing.id), thing]);
    setThings((now) => now.filter((t) => t.id !== thing.id));
    if (!thing.fromHome) return;
    // Off their list too, so that it is not offered for the next pickup.
    solved('things');
    void keepAtHome(thing.id).then((result) => {
      if (!result || result.ok) return;
      setThings((now) => [thing, ...now]);
      setProblem({ at: 'things', text: result.message ?? 'That did not work. Try again.' });
    });
  };
  const solved = (at: Problem['at']) => setProblem((was) => (was?.at === at ? undefined : was));

  function show(at: Problem['at'], text: string) {
    setProblem({ at, text });
    form.current?.querySelector<HTMLElement>(`[data-part="${at}"] input`)?.focus();
  }

  function book() {
    if (!site) return show('site', 'Pick the place closest to you.');
    if (!when) return show('day', dropOff ? 'Pick a time.' : 'Pick a day.');
    if (!dropOff && address.trim().length < 5) return show('address', 'Add your street address.');
    if (agreement != null && !agreed)
      return show('agreement', 'Read the storage agreement and tick the box first.');
    setProblem(undefined);
    pickupId.current ??= crypto.randomUUID();
    const booking = {
      pickupId: pickupId.current,
      notes,
      things: things.map((t) => ({ ...t, shared })),
      ownerId,
      of,
      agreement,
    };
    startBooking(async () => {
      const result = await (dropOff
        ? bookADropOff({ ...booking, windowId: when })
        : bookAPickup({ ...booking, siteId: site.id, date: when, address }));
      if (result && !result.ok)
        setProblem({ at: 'book', text: result.message ?? 'That did not work. Try again.' });
    });
  }

  const problemAt = (at: Problem['at']) =>
    problem?.at === at && <FormMessage state={{ ok: false, message: problem.text }} />;

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        book();
      }}
      className="mt-6 flex flex-col gap-8"
    >
      {sites.length > 1 && (
        <fieldset data-part="site" className="flex flex-col gap-3">
          <legend className={legend}>{dropOff ? 'Which storage?' : 'Where are you?'}</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {sites.map((s) => (
              <label key={s.id} className={choice}>
                <input
                  type="radio"
                  name="site"
                  className="sr-only"
                  checked={s.id === siteId}
                  onChange={() => {
                    setSiteId(s.id);
                    setWhen(undefined);
                    solved('site');
                  }}
                />
                {s.label}
              </label>
            ))}
          </div>
          {problemAt('site')}
        </fieldset>
      )}

      <fieldset data-part="day" className="flex flex-col gap-3">
        <legend className={legend}>{dropOff ? 'Time' : 'Day'}</legend>
        {!site ? (
          <p className="mt-3 text-muted">Pick a place first.</p>
        ) : dropOff ? (
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-muted">You bring them to us{site.at}.</p>
            <TimeChoices
              legend="Time to bring them"
              none="No times are open right now. Check again soon, or book a pickup."
              slots={site.times}
              value={when}
              onChange={(id) => {
                setWhen(id);
                solved('day');
              }}
            />
          </div>
        ) : site.days.length === 0 ? (
          <p className="mt-3 text-muted">No pickup days are open there right now.</p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {site.days.map((d) => (
              <label key={d.date} className={choice}>
                <input
                  type="radio"
                  name="day"
                  className="sr-only"
                  checked={d.date === when}
                  onChange={() => {
                    setWhen(d.date);
                    solved('day');
                  }}
                />
                {d.label}
              </label>
            ))}
          </div>
        )}
        {problemAt('day')}
      </fieldset>

      {!dropOff && (
        <div data-part="address" className="flex flex-col gap-3">
          <label className="flex flex-col gap-3">
            <span className={legend}>Address</span>
            <input
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                solved('address');
              }}
              maxLength={300}
              placeholder="Street address and city"
              autoComplete="street-address"
              className={control}
            />
          </label>
          {problemAt('address')}
        </div>
      )}

      <fieldset>
        <legend className={legend}>
          {dropOff ? 'What are you bringing?' : 'What are we picking up?'}
        </legend>
        <p className="mt-1 text-muted">
          {dropOff
            ? 'A rough count is fine: we count everything with you when you come.'
            : 'A rough count is fine: the driver counts everything with you at your door.'}
          {things.some((t) => !t.fromHome && kept.some((k) => k.id === t.id)) &&
            ' What is already here was kept from last time. Take off anything that stays this time.'}
          {things.some((t) => t.fromHome) &&
            ' What you listed at home is here too. Taking something off keeps it at home.'}
          {later > 0 &&
            ` One ${word} holds ${MAX_PICKUP_THINGS} things. ${count(later, 'thing')} more ${later === 1 ? 'stays' : 'stay'} on your list for the next one.`}
        </p>
        {problemAt('things')}
        {namedThings(things).length > 0 && (
          <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-white px-4">
            {namedThings(things).map((t) => (
              <li key={t.id} className="flex items-center gap-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold break-words">{t.title}</p>
                  {t.size && <p className="text-sm text-muted">{SIZE_LABELS[t.size]}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => takeOff(t)}
                  className="min-h-11 px-2 font-semibold underline"
                >
                  Remove<span className="sr-only"> {t.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {PICKUP_CHOICES.map((c) => {
            const count = countOf(things, c);
            return (
              <li
                key={c.title}
                className={`flex items-center gap-2 rounded-xl border px-4 py-2 ${count > 0 ? 'border-green bg-green-tint' : 'border-line bg-white'}`}
              >
                <span className="flex-1 font-semibold">{c.label}</span>
                <button
                  type="button"
                  aria-label={`One fewer: ${c.label}`}
                  disabled={count === 0}
                  onClick={() => takeOff(lastOf(things, c))}
                  className={step}
                >
                  −
                </button>
                <output aria-label={c.label} className="w-7 text-center font-semibold">
                  {count}
                </output>
                <button
                  type="button"
                  aria-label={`One more: ${c.label}`}
                  disabled={full}
                  onClick={() => more(c)}
                  className={step}
                >
                  +
                </button>
              </li>
            );
          })}
        </ul>
        {full && (
          <p className="mt-2 text-sm">
            That is the most one {word} can hold. Contact us for a bigger one.
          </p>
        )}
      </fieldset>

      <label className="flex flex-col gap-3">
        <span className={legend}>Anything {dropOff ? 'we' : 'the driver'} should know?</span>
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          placeholder={
            dropOff
              ? 'Optional, such as a heavy dresser'
              : 'Optional, such as stairs or a heavy dresser'
          }
          className={control}
        />
      </label>

      {agreement != null && (
        <div data-part="agreement" className="flex flex-col gap-2">
          <AgreementTick
            agreed={agreed}
            onChange={(next) => {
              setAgreed(next);
              solved('agreement');
            }}
          />
          {problemAt('agreement')}
        </div>
      )}

      <div className="flex flex-col items-start gap-3">
        {problemAt('book')}
        {site?.price && <p>{site.price}</p>}
        <button type="submit" disabled={busy || things.length === 0} className={primary}>
          {things.length === 0
            ? 'Choose what you have first'
            : busy
              ? 'Booking…'
              : `Book ${word} of ${things.length} ${things.length === 1 ? 'thing' : 'things'}`}
        </button>
      </div>
    </form>
  );
}
