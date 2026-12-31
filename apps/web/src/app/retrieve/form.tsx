'use client';
import { count, findThings, searchable } from '@storage/core';
import { useMemo, useRef, useState, useTransition } from 'react';
import { control, plain, primary } from '@/components/action-form';
import { FormMessage } from '@/components/form-message';
import { TimeChoices, type Slot } from '@/components/time-choices';
import { bookAVisit } from './actions';

type Place = {
  id: string;
  label: string;
  /** " at 601 Front St, Nelson" */ at: string;
  times: Slot[];
};
type Thing = { id: string; siteId: string; name: string; place: string | null; forSale: boolean };
/** What went wrong, shown next to the part it is about. */
type Problem = { at: 'things' | 'time' | 'book'; text: string };

/** With more than this, there is a box to search in. */
const MANY = 10;

/** Pick what to collect and when, then say yes. */
export function RetrieveForm({
  places,
  things,
  of,
}: {
  places: Place[];
  things: Thing[];
  /** Whose things to show after it. */
  of?: string;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [words, setWords] = useState('');
  const [time, setTime] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [busy, startBooking] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  // One for this form, so that a second try after a lost answer does not book twice.
  const bookingId = useRef<string>(undefined);

  const all = useMemo(
    () => things.map((t) => ({ ...t, find: searchable([t.name, t.place]) })),
    [things],
  );
  const shown = findThings(words, all).found;
  const picked = things.filter((t) => chosen.includes(t.id));
  // One visit is to one place. Until something is picked, the times of the first one show.
  const place = places.find((p) => p.id === (picked[0] ?? things[0])?.siteId);
  const slot = place?.times.find((s) => s.id === time && s.left > 0);
  const what = picked.length === 1 ? picked[0]!.name : count(picked.length, 'thing');

  const solved = (at: Problem['at']) => setProblem((was) => (was?.at === at ? undefined : was));
  function show(at: Problem['at'], text: string) {
    setProblem({ at, text });
    form.current?.querySelector<HTMLElement>(`[data-part="${at}"] input`)?.focus();
  }

  function toggle(one: Thing) {
    solved('things');
    setAsking(false);
    setChosen((now) =>
      now.includes(one.id)
        ? now.filter((id) => id !== one.id)
        : // What is at another place is another visit.
          [...now.filter((id) => things.find((t) => t.id === id)?.siteId === one.siteId), one.id],
    );
  }

  function check() {
    if (picked.length === 0) return show('things', 'Pick at least one.');
    if (!slot) return show('time', 'Pick a time.');
    setProblem(undefined);
    setAsking(true);
  }

  function book(windowId: string) {
    bookingId.current ??= crypto.randomUUID();
    const visit = { bookingId: bookingId.current, windowId, itemIds: picked.map((t) => t.id), of };
    startBooking(async () => {
      const result = await bookAVisit(visit);
      if (!result || result.ok) return;
      setAsking(false);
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
        if (!asking) check();
      }}
      className="mt-6 flex flex-col gap-8"
    >
      <p>Pick what you want back and when you come. We have it ready for you.</p>
      <fieldset data-part="things" disabled={busy} className="flex flex-col gap-3">
        <legend className="font-display text-xl font-bold">What would you like back?</legend>
        {things.length > MANY && (
          <label className="mt-3 flex flex-col gap-1 text-sm font-semibold">
            Search these
            <input
              type="search"
              value={words}
              onChange={(e) => setWords(e.target.value)}
              placeholder="Skis, or Bin B-09"
              className={`${control} text-base`}
            />
          </label>
        )}
        {shown.length === 0 && <p className="text-muted">Nothing here is called that.</p>}
        {places.map((p) => {
          const here = shown.filter((t) => t.siteId === p.id);
          return (
            here.length > 0 && (
              <div key={p.id} className="mt-3">
                {places.length > 1 && <p className="mb-2 font-semibold">{p.label}</p>}
                <ul className="flex flex-col gap-2">
                  {here.map((t) => (
                    <li key={t.id}>
                      <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-white px-4 py-3 has-checked:border-green has-checked:bg-green-tint">
                        <input
                          type="checkbox"
                          checked={chosen.includes(t.id)}
                          onChange={() => toggle(t)}
                          className="size-5 shrink-0"
                        />
                        <span className="min-w-0">
                          <span className="block font-semibold break-words">{t.name}</span>
                          <span className="block text-sm text-muted">
                            {[t.place, t.forSale && 'for sale'].filter(Boolean).join(', ')}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )
          );
        })}
        {problemAt('things')}
      </fieldset>

      <section data-part="time" aria-labelledby="when" className="flex flex-col gap-3">
        <h2 id="when" className="font-display text-xl font-bold">
          When do you come?
        </h2>
        {place?.at && <p className="text-muted">You collect it{place.at}.</p>}
        <TimeChoices
          legend="Time to collect"
          none="No times are open right now. Check again soon, or have a bin delivered."
          slots={place?.times ?? []}
          value={slot?.id}
          onChange={(id) => {
            setTime(id);
            setAsking(false);
            solved('time');
          }}
        />
        {problemAt('time')}
      </section>

      <div className="flex flex-col items-start gap-3">
        {problemAt('book')}
        {asking && slot ? (
          <div role="group" aria-label="Are you sure?" className="flex flex-col gap-3">
            <p>
              <strong>
                Collect {what} {slot.label}?
              </strong>{' '}
              {picked.some((t) => t.forSale) && 'What is for sale comes off sale. '}
              Until we have it ready, you can still keep it stored.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => book(slot.id)}
                className={primary}
              >
                {busy ? 'Booking…' : 'Yes, book it'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setAsking(false)}
                className={plain}
              >
                Not yet
              </button>
            </div>
          </div>
        ) : (
          <button type="submit" className={primary}>
            {picked.length === 0
              ? 'Pick what you want first'
              : `Collect ${count(picked.length, 'thing')}`}
          </button>
        )}
      </div>
    </form>
  );
}
