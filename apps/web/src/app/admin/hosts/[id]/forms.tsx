'use client';
import { CHECK_ENDS, HOST_NEED, type HostCheckKind } from '@storage/core';
import { useState, type TextareaHTMLAttributes } from 'react';
import { ActionForm, control, danger, Field, plain, primary } from '@/components/action-form';
import {
  addStay,
  approve,
  clearHelper,
  endStay,
  pauseIt,
  refuse,
  removeHelper,
  resumeIt,
  saveCheck,
} from '../actions';

function Words({
  label,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <textarea rows={2} maxLength={2000} {...props} className={`${control} py-2`} />
    </label>
  );
}

export function CheckForm({
  id,
  kinds,
  today,
}: {
  id: string;
  kinds: HostCheckKind[];
  today: string;
}) {
  const [kind, setKind] = useState(kinds[0]!);
  const [passed, setPassed] = useState(true);
  return (
    <ActionForm action={saveCheck} submit="Save the result">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Check
          <select
            name="kind"
            value={kind}
            onChange={(e) => setKind(kinds.find((k) => k === e.target.value) ?? kind)}
            className={control}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {HOST_NEED[k].name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Result
          <select
            name="passed"
            value={passed ? 'yes' : 'no'}
            onChange={(e) => setPassed(e.target.value === 'yes')}
            className={control}
          >
            <option value="yes">Passed</option>
            <option value="no">Did not pass</option>
          </select>
        </label>
        <Field label="Checked on" name="checked_on" type="date" defaultValue={today} required />
        {passed && (
          <Field
            label={`Good until${CHECK_ENDS.includes(kind) ? '' : ' (if it ends)'}`}
            name="expires_on"
            type="date"
            required={CHECK_ENDS.includes(kind)}
          />
        )}
      </div>
      <Words
        label={passed ? 'Note (the host can read it)' : 'Why not (the host reads it)'}
        name="note"
        maxLength={1000}
        required={!passed}
      />
    </ActionForm>
  );
}

export function ApproveForm({ id }: { id: string }) {
  return (
    <ActionForm action={approve} submit="Approve as a host" buttonClass={primary}>
      <input type="hidden" name="id" value={id} />
      <Words label="Why you approve (kept in the history)" name="note" />
    </ActionForm>
  );
}

export function RefuseForm({ id, host }: { id: string; host: boolean }) {
  return (
    <ActionForm action={refuse} submit={host ? 'End their hosting' : 'Refuse'} buttonClass={danger}>
      <input type="hidden" name="id" value={id} />
      <Words label="Why (the host reads it)" name="reason" required />
    </ActionForm>
  );
}

export function PauseForm({ id, paused }: { id: string; paused: boolean }) {
  return paused ? (
    <ActionForm action={resumeIt} submit="End the pause" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  ) : (
    <ActionForm action={pauseIt} submit="Pause them" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
      <Words label="Why (the host reads it)" name="reason" required />
    </ActionForm>
  );
}

export function ClearHelperForm({ id, name, today }: { id: string; name: string; today: string }) {
  return (
    <ActionForm
      action={clearHelper}
      submit={`${name} passed ID and criminal record`}
      buttonClass={plain}
    >
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Checked on" name="checked_on" type="date" defaultValue={today} required />
        <Field label="Good until" name="expires_on" type="date" required />
      </div>
    </ActionForm>
  );
}

export function RemoveHelperForm({ id, name }: { id: string; name: string }) {
  return (
    <ActionForm action={removeHelper} submit={`Remove ${name}`} buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}

/** Until people can book, we say who stores with a host. */
export function AddStayForm({ id, ready }: { id: string; ready: boolean }) {
  return (
    <ActionForm action={addStay} submit="Add them" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
      <Field label="Customer’s email" name="email" type="email" required autoComplete="off" />
      <label className="flex flex-col gap-1 text-sm font-semibold">
        What for
        <select name="practice" defaultValue="yes" className={control}>
          <option value="yes">A practice: cleared away when it ends</option>
          {ready && <option value="no">For real</option>}
        </select>
      </label>
    </ActionForm>
  );
}

export function EndStayForm({
  id,
  practice,
  things,
}: {
  id: string;
  practice: boolean;
  things: number;
}) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={plain}>
        {practice ? 'End the practice' : 'End it'}
      </button>
    );
  return (
    <ActionForm
      action={endStay}
      submit="Yes, end it"
      buttonClass={danger}
      extra={
        <button type="button" onClick={() => setSure(false)} className={plain}>
          Keep it
        </button>
      }
    >
      <input type="hidden" name="id" value={id} />
      <p className="text-sm">
        {practice
          ? `This clears away ${things} practice ${things === 1 ? 'thing' : 'things'} and the bins, and frees the labels.`
          : 'Only when all of their things are collected.'}
      </p>
    </ActionForm>
  );
}
