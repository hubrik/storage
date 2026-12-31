'use client';
// The order of a thing that its owner sends: when it comes, that it arrived, or what is wrong.
import { addressLines, homeDay, type Sending } from '@storage/api';
import { useActionState, useState } from 'react';
import { tellUs, type BookState } from './actions';

const button =
  'min-h-12 rounded-xl border border-line-strong bg-white px-6 font-semibold disabled:opacity-60';

export function SentByOwner({
  token,
  sending,
  done,
}: {
  token: string;
  sending: Sending;
  done: boolean;
}) {
  const [state, action, pending] = useActionState<BookState, FormData>(tellUs, null);
  const [wrong, setWrong] = useState(false);
  return (
    <section className="mt-8 rounded-xl border border-line bg-white p-5">
      <h2 className="font-display text-xl font-bold">
        {done
          ? 'It has arrived'
          : sending.shipped_at
            ? 'It is on its way'
            : 'Its owner sends it to you'}
      </h2>
      {!done && (
        <p className="mt-2">
          {sending.shipped_at
            ? `Sent on ${homeDay(sending.shipped_at)}${sending.carrier ? ` with ${sending.carrier}` : ''}.`
            : `They send it by ${homeDay(sending.ship_by)}. If they do not, you get your money back.`}
        </p>
      )}
      {sending.shipped_at && sending.tracking && !done && (
        <p className="mt-1">
          Tracking number: <strong className="select-all">{sending.tracking}</strong>
        </p>
      )}
      {sending.ship_to && !done && (
        <address className="mt-3 text-muted not-italic">
          {addressLines(sending.ship_to).map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </address>
      )}
      {sending.problem && !done && (
        <div className="mt-4 rounded-xl bg-sale-tint p-3">
          <p className="font-semibold">You told us that something is wrong</p>
          <p className="mt-1 whitespace-pre-line">{sending.problem}</p>
          <p className="mt-1 text-sm">
            The seller knows, and so do we. They are not paid until this is settled. We email you.
          </p>
        </div>
      )}
      {!done && (
        <form action={action} className="mt-4 space-y-3">
          <input type="hidden" name="token" value={token} />
          {wrong ? (
            <>
              <label className="flex flex-col gap-1 font-semibold">
                What is wrong? The seller reads this.
                <textarea
                  name="problem"
                  required
                  maxLength={1000}
                  rows={4}
                  className="rounded-lg border border-field bg-white p-3 font-normal"
                />
              </label>
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={pending} className={button}>
                  Send
                </button>
                <button type="button" onClick={() => setWrong(false)} className={button}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              {sending.shipped_at && (
                <p className="text-sm text-muted">
                  Look it over first. Once you say that it is fine, we pay the seller.
                  {sending.settles_at &&
                    !sending.problem &&
                    ` If you say nothing, we do that on ${homeDay(sending.settles_at)}.`}
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                {sending.shipped_at && (
                  <button
                    type="submit"
                    name="arrived"
                    value="yes"
                    disabled={pending}
                    className="min-h-12 rounded-xl bg-green px-6 font-semibold text-white hover:bg-green-dark disabled:opacity-60"
                  >
                    It arrived and it is fine
                  </button>
                )}
                <button type="button" onClick={() => setWrong(true)} className={button}>
                  {sending.problem ? 'Change what is wrong' : 'Something is wrong'}
                </button>
              </div>
            </>
          )}
        </form>
      )}
      {state && (
        <p
          role={state.ok ? 'status' : 'alert'}
          className={`mt-3 ${state.ok ? 'text-green' : 'text-danger'}`}
        >
          {state.message}
        </p>
      )}
    </section>
  );
}
