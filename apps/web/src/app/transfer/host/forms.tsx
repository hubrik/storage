'use client';
import { visitDays } from '@storage/core';
import { useMemo, useState, type ReactNode } from 'react';
import { ActionForm, control, danger, plain, primary } from '@/components/action-form';
import { HostPhotos } from '@/components/host-photos';
import { useOnce } from '@/components/use-once';
import { ask, askUs, callOff, collect, confirm, move, notice, notRight } from './actions';

const pill =
  'flex min-h-11 cursor-pointer items-center rounded-lg border border-line-strong bg-white px-3 has-checked:border-green has-checked:bg-green-tint has-focus-visible:outline-2';

/** When someone can come: first the day, then the half hour. */
function VisitTimes({ slots, timeZone }: { slots: string[]; timeZone: string }) {
  const days = useMemo(() => visitDays(slots, timeZone), [slots, timeZone]);
  const [picked, setPicked] = useState<string>();
  const day = days.find((d) => d.day === picked);
  if (days.length === 0)
    return <p className="text-muted">No times are open in the next three weeks.</p>;
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Day</legend>
        <div className="flex flex-wrap gap-2">
          {days.map((d) => (
            <label key={d.day} className={pill}>
              <input
                type="radio"
                name="day"
                value={d.day}
                checked={d.day === picked}
                onChange={() => setPicked(d.day)}
                className="sr-only"
              />
              {d.short}
            </label>
          ))}
        </div>
      </fieldset>
      {day && (
        // Another day is another list, with nothing picked.
        <fieldset key={day.day}>
          <legend className="mb-2 text-sm font-semibold">Time</legend>
          <div className="flex flex-wrap gap-2">
            {day.times.map((t) => (
              <label key={t.at} className={pill}>
                <input type="radio" name="starts_at" value={t.at} className="sr-only" />
                {t.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}

/** A button that opens what it is about, with a way back. */
export function Opens({
  label,
  back,
  children,
}: {
  label: string;
  back: string;
  children: (close: ReactNode) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`self-start ${plain}`}>
        {label}
      </button>
    );
  return children(
    <button type="button" onClick={() => setOpen(false)} className={plain}>
      {back}
    </button>,
  );
}

export function AskForm({
  me,
  host,
  bins,
  large,
  slots,
  rules,
}: {
  me: string;
  host: { id: string; name: string; timeZone: string };
  bins: number;
  large: number;
  slots: string[];
  rules: string[];
}) {
  const send = useOnce(ask);

  return (
    <ActionForm action={send} submit={`Ask ${host.name}`}>
      <input type="hidden" name="host" value={host.id} />
      <input type="hidden" name="bins" value={bins} />
      <input type="hidden" name="large" value={large} />
      <h2 className="font-display text-xl font-bold">What do you bring?</h2>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        In a few words
        <textarea
          name="what"
          rows={3}
          maxLength={1000}
          placeholder="Camping gear and winter clothes"
          className={`${control} py-2`}
        />
      </label>
      <HostPhotos
        me={me}
        hint={`A photo or two helps ${host.name} to say yes.`}
        alt="of what you bring"
      />
      <h2 className="mt-2 font-display text-xl font-bold">When do you come?</h2>
      <VisitTimes slots={slots} timeZone={host.timeZone} />
      <h2 className="mt-2 font-display text-xl font-bold">The rules</h2>
      <ul className="list-disc space-y-1 pl-5">
        {rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <label className="flex min-h-11 items-center gap-3 font-semibold">
        <input type="checkbox" name="rules" className="size-5 shrink-0" />I agree to these rules
      </label>
    </ActionForm>
  );
}

export function MoveForm({
  visit,
  slots,
  timeZone,
}: {
  visit: string;
  slots: string[];
  timeZone: string;
}) {
  return (
    <Opens label="Another time" back="Never mind">
      {(close) => (
        <ActionForm action={move} submit="Change the time" extra={close}>
          <input type="hidden" name="visit" value={visit} />
          <VisitTimes slots={slots} timeZone={timeZone} />
        </ActionForm>
      )}
    </Opens>
  );
}

export function CallOffForm({ visit, host }: { visit: string; host: string }) {
  return (
    <Opens label="Call it off" back="Keep it">
      {(close) => (
        <ActionForm action={callOff} submit="Yes, call it off" buttonClass={danger} extra={close}>
          <input type="hidden" name="visit" value={visit} />
          <p>Call the visit off? We tell {host}.</p>
        </ActionForm>
      )}
    </Opens>
  );
}

export function ConfirmForm({ visit, host }: { visit: string; host: string }) {
  return (
    <>
      <ActionForm action={confirm} submit="Yes, all of it is right">
        <input type="hidden" name="visit" value={visit} />
      </ActionForm>
      <Opens label="Something is not right" back="Never mind">
        {(close) => (
          <ActionForm action={notRight} submit="Send it back" buttonClass={primary} extra={close}>
            <input type="hidden" name="visit" value={visit} />
            <label className="flex flex-col gap-1 text-sm font-semibold">
              What is not right? {host} reads it.
              <textarea name="problem" rows={2} maxLength={1000} className={`${control} py-2`} />
            </label>
          </ActionForm>
        )}
      </Opens>
    </>
  );
}

export function CollectForm({
  stay,
  things,
  slots,
  timeZone,
}: {
  stay: string;
  things: { id: string; title: string; bin?: string }[];
  slots: string[];
  timeZone: string;
}) {
  const send = useOnce(collect);
  return (
    <Opens label="Collect things" back="Never mind">
      {(close) => (
        <ActionForm action={send} submit="Book it" extra={close}>
          <input type="hidden" name="stay" value={stay} />
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">What do you want back?</legend>
            <ul className="flex flex-col gap-2">
              {things.map((t) => (
                <li key={t.id}>
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-white px-4 py-2 has-checked:border-green has-checked:bg-green-tint">
                    <input type="checkbox" name="item" value={t.id} className="size-5 shrink-0" />
                    <span className="min-w-0 break-words">
                      {t.title}
                      {t.bin && <span className="text-sm text-muted">, {t.bin}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <VisitTimes slots={slots} timeZone={timeZone} />
        </ActionForm>
      )}
    </Opens>
  );
}

export function NoticeForm({
  stay,
  host,
  days,
  given,
}: {
  stay: string;
  host: string;
  days: number;
  /** They gave notice, and can take it back. */
  given: boolean;
}) {
  if (given)
    return (
      <ActionForm action={notice} submit="Take the notice back" buttonClass={plain}>
        <input type="hidden" name="stay" value={stay} />
        <input type="hidden" name="on" value="no" />
      </ActionForm>
    );
  return (
    <Opens label="End the storage" back="Keep storing">
      {(close) => (
        <ActionForm action={notice} submit="Yes, give notice" buttonClass={danger} extra={close}>
          <input type="hidden" name="stay" value={stay} />
          <input type="hidden" name="on" value="yes" />
          <p>
            Stop storing with {host}? It ends in {days} days. Collect everything before then.
          </p>
        </ActionForm>
      )}
    </Opens>
  );
}

/** Everything has to leave, and they cannot come. */
export function AskUsForm({ stay }: { stay: string }) {
  return (
    <ActionForm action={askUs} submit="I cannot come, please collect it for me" buttonClass={plain}>
      <input type="hidden" name="stay" value={stay} />
    </ActionForm>
  );
}
