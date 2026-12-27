'use client';
import { binTitle, thingsLine, type BinToDeliver } from '@storage/api';
import { formatCents } from '@storage/core';
import { useRef, useState, useTransition } from 'react';
import { control, primary } from '@/components/action-form';
import { AgreementTick } from '@/components/agreement-tick';
import { FormMessage } from '@/components/form-message';
import { bookADelivery } from './actions';

type Site = {
  id: string;
  label: string;
  days: { date: string; label: string }[];
  /** What the trip costs, in words. */
  price: string;
  bins: BinToDeliver[];
};
/** What went wrong, shown next to the part it is about. */
type Problem = { at: 'bins' | 'day' | 'address' | 'agreement' | 'book'; text: string };

const legend = 'font-display text-xl font-bold';
const choice =
  'flex min-h-11 cursor-pointer items-center rounded-full border border-field bg-white px-4 font-semibold has-checked:border-ink has-checked:bg-ink has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-green';

/** Have bins delivered: which ones, the day and the address. */
export function BookDelivery({
  sites,
  chosen: chosenBefore,
  address: lastAddress,
  agreement,
  ownerId,
  of,
}: {
  sites: Site[];
  /** The bin they came here for. */
  chosen?: string;
  address: string;
  /** The storage agreement they still have to accept. */
  agreement?: number;
  /** Someone whose team they are on. Left out: for themselves. */
  ownerId?: string;
  /** Whose things to show after it. */
  of?: string;
}) {
  const all = sites.flatMap((s) => s.bins);
  const [chosen, setChosen] = useState(() =>
    // One bin needs no choosing.
    all.filter((b) => b.id === chosenBefore || all.length === 1).map((b) => b.id),
  );
  const [date, setDate] = useState<string>();
  const [address, setAddress] = useState(lastAddress);
  const [notes, setNotes] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [busy, startBooking] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  // One for this form, so that a second try after a lost answer does not book twice.
  const deliveryId = useRef<string>(undefined);

  // A trip starts at one place. Until a bin is chosen, the days of the first one show.
  const site = sites.find((s) => s.bins.some((b) => chosen.includes(b.id))) ?? sites[0]!;
  const picked = site.bins.filter((b) => chosen.includes(b.id));
  const day = site.days.find((d) => d.date === date)?.date;
  const price = site.bins[0]?.price_cents ?? 0;

  const solved = (at: Problem['at']) => setProblem((was) => (was?.at === at ? undefined : was));
  function show(at: Problem['at'], text: string) {
    setProblem({ at, text });
    form.current?.querySelector<HTMLElement>(`[data-part="${at}"] input`)?.focus();
  }

  function toggle(bin: BinToDeliver) {
    solved('bins');
    setChosen((now) =>
      now.includes(bin.id)
        ? now.filter((id) => id !== bin.id)
        : // Bins at another place go on another trip.
          [...now.filter((id) => all.find((b) => b.id === id)?.site_id === bin.site_id), bin.id],
    );
  }

  function book() {
    if (picked.length === 0) return show('bins', 'Pick at least one bin.');
    if (!day) return show('day', 'Pick a day.');
    if (address.trim().length < 5) return show('address', 'Add your street address.');
    if (agreement != null && !agreed)
      return show('agreement', 'Read the storage agreement and tick the box first.');
    setProblem(undefined);
    deliveryId.current ??= crypto.randomUUID();
    const booking = {
      deliveryId: deliveryId.current,
      binIds: picked.map((b) => b.id),
      date: day,
      address,
      notes,
      ownerId,
      of,
      agreement,
    };
    startBooking(async () => {
      const result = await bookADelivery(booking);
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
      <fieldset data-part="bins" className="flex flex-col gap-3">
        <legend className={legend}>Which bins?</legend>
        {sites.map((s) => (
          <div key={s.id} className="mt-3">
            {sites.length > 1 && <p className="mb-2 font-semibold">{s.label}</p>}
            <ul className="flex flex-col gap-2">
              {s.bins.map((b) => (
                <li key={b.id}>
                  <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-white px-4 py-3 has-checked:border-green has-checked:bg-green-tint">
                    <input
                      type="checkbox"
                      checked={chosen.includes(b.id)}
                      onChange={() => toggle(b)}
                      className="size-5 shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold">{binTitle(b)}</span>
                      <span className="block text-sm break-words text-muted">
                        {thingsLine(b.things, 5)}
                      </span>
                      {b.sold > 0 && (
                        <span className="block text-sm text-muted">
                          {b.sold === 1 ? '1 sold thing stays' : `${b.sold} sold things stay`} with
                          us for the buyer
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {problemAt('bins')}
      </fieldset>

      <fieldset data-part="day" className="flex flex-col gap-3">
        <legend className={legend}>Day</legend>
        {site.days.length === 0 ? (
          <p className="mt-3 text-muted">No days are open right now.</p>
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

      <label className="flex flex-col gap-3">
        <span className={legend}>Anything the driver should know?</span>
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          placeholder="Optional, such as stairs or where to ring"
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
        <p>{site.price}</p>
        <button type="submit" disabled={busy || picked.length === 0} className={primary}>
          {picked.length === 0
            ? 'Pick a bin first'
            : busy
              ? 'Booking…'
              : `Book delivery of ${picked.length === 1 ? binTitle(picked[0]!) : `${picked.length} bins`}${price > 0 ? ` for ${formatCents(price)}` : ''}`}
        </button>
      </div>
    </form>
  );
}
