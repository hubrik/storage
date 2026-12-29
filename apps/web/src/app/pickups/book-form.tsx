'use client';
import {
  addOne,
  AI_HELP,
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
import { bookAPickup, keepAtHome } from './actions';

type Site = {
  id: string;
  label: string;
  days: { date: string; label: string }[];
  /** What a pickup there costs, in words. */
  price: string | null;
};
/** What went wrong, shown next to the part it is about. */
type Problem = { at: 'site' | 'day' | 'address' | 'things' | 'agreement' | 'book'; text: string };

const legend = 'font-display text-xl font-bold';
const choice =
  'flex min-h-11 cursor-pointer items-center rounded-full border border-field bg-white px-4 font-semibold has-checked:border-ink has-checked:bg-ink has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-green';
const step =
  'flex size-11 items-center justify-center rounded-full border border-field bg-white text-xl font-semibold disabled:opacity-60';

/** Book a pickup by picking: the day, the address, and roughly what there is. */
export function BookForm({
  sites,
  address: lastAddress,
  kept,
  later,
  agreement,
  aiTeam,
  ownerId,
  of,
  shared,
}: {
  sites: Site[];
  address: string;
  /** Things from a cancelled pickup, still to collect, and those listed at home. */
  kept: PickupThing[];
  /** How many more are listed at home than one pickup holds. */
  later: number;
  /** The storage agreement they still have to accept. */
  agreement?: number;
  /** What they said before about our team using AI. Null: not asked. */
  aiTeam: boolean | null;
  /** Someone whose team they are on. Left out: for themselves. */
  ownerId?: string;
  /** Whose things to show after it. */
  of?: string;
  /** What is new here belongs to the team. */
  shared?: boolean;
}) {
  const [siteId, setSiteId] = useState(sites.length === 1 ? sites[0]!.id : undefined);
  const [date, setDate] = useState<string>();
  const [address, setAddress] = useState(lastAddress);
  const [notes, setNotes] = useState('');
  const [things, setThings] = useState(kept);
  // Taken off the list: not booked, but the first to come back when they want one more after all.
  const [takenOff, setTakenOff] = useState<PickupThing[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [ai, setAi] = useState(aiTeam === true);
  const [problem, setProblem] = useState<Problem>();
  const [busy, startBooking] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  // One for this form, so that a second try after a lost answer does not book twice.
  const pickupId = useRef<string>(undefined);

  const site = sites.find((s) => s.id === siteId);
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
    if (!date) return show('day', 'Pick a day.');
    if (address.trim().length < 5) return show('address', 'Add your street address.');
    if (agreement != null && !agreed)
      return show('agreement', 'Read the storage agreement and tick the box first.');
    setProblem(undefined);
    pickupId.current ??= crypto.randomUUID();
    const booking = {
      pickupId: pickupId.current,
      siteId: site.id,
      date,
      address,
      notes,
      things: things.map((t) => ({ ...t, shared })),
      ownerId,
      of,
      agreement,
      aiTeam: ai === (aiTeam === true) ? undefined : ai,
    };
    startBooking(async () => {
      const result = await bookAPickup(booking);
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
          <legend className={legend}>Where are you?</legend>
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
                    setDate(undefined);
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
        <legend className={legend}>Day</legend>
        {!site ? (
          <p className="mt-3 text-muted">Pick a place first.</p>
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
                  checked={d.date === date}
                  onChange={() => {
                    setDate(d.date);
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

      <fieldset>
        <legend className={legend}>What are we picking up?</legend>
        <p className="mt-1 text-muted">
          A rough count is fine: the driver counts everything with you at your door.
          {things.some((t) => !t.fromHome && kept.some((k) => k.id === t.id)) &&
            ' What is already here was kept from last time. Take off anything we should leave.'}
          {things.some((t) => t.fromHome) &&
            ' What you listed at home is here too. Taking something off keeps it at home.'}
          {later > 0 &&
            ` One pickup holds ${MAX_PICKUP_THINGS} things. ${count(later, 'thing')} more ${later === 1 ? 'stays' : 'stay'} on your list for the next one.`}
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
            That is the most one pickup can hold. Contact us for a bigger one.
          </p>
        )}
      </fieldset>

      <label className="flex flex-col gap-3">
        <span className={legend}>Anything the driver should know?</span>
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          placeholder="Optional, such as stairs or a heavy dresser"
          className={control}
        />
      </label>

      {!ownerId && (
        <label className="flex min-h-11 items-start gap-3">
          <input
            type="checkbox"
            checked={ai}
            onChange={(e) => setAi(e.target.checked)}
            className="mt-0.5 size-5 shrink-0"
          />
          <span>
            {AI_HELP.atPickup}
            <span className="block text-sm text-muted">{AI_HELP.atPickupMore}</span>
          </span>
        </label>
      )}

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
              : `Book pickup of ${things.length} ${things.length === 1 ? 'thing' : 'things'}`}
        </button>
      </div>
    </form>
  );
}
