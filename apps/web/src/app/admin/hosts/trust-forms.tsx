'use client';
import { HOST_CLAIM_OUTCOME, HOST_CLAIM_OUTCOMES, type PlaceRow } from '@storage/core';
import { useState, type TextareaHTMLAttributes } from 'react';
import { ActionForm, control, danger, Field, plain, primary } from '@/components/action-form';
import { PlacePicker } from '@/components/place-picker';
import { useOnce } from '@/components/use-once';
import {
  addToClaim,
  askCheck,
  closeCheck,
  closeClaim,
  closeReport,
  endMoveOut,
  fetchPiece,
  hideReview,
  startMoveOut,
} from './trust-actions';

function Words({
  label,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <textarea name="words" rows={2} maxLength={2000} {...props} className={`${control} py-2`} />
    </label>
  );
}

export function AskCheckForm({ id, practice }: { id: string; practice: boolean }) {
  return (
    <ActionForm
      action={askCheck}
      submit={practice ? 'Ask for a practice check' : 'Ask for a surprise check'}
      buttonClass={plain}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="practice" value={practice ? 'yes' : 'no'} />
    </ActionForm>
  );
}

export function CloseCheckForm({ id, all }: { id: string; all: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      {all && (
        <ActionForm action={closeCheck} submit="It is right">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="right" value="yes" />
        </ActionForm>
      )}
      <ActionForm action={closeCheck} submit="It is not right" buttonClass={danger}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="right" value="no" />
        <Words label="What is not right? The host reads it." maxLength={1000} required />
      </ActionForm>
    </div>
  );
}

export function TeamNoteForm({ claim }: { claim: string }) {
  const send = useOnce(addToClaim, 'once');
  return (
    <ActionForm action={send} submit="Write to both" buttonClass={plain}>
      <input type="hidden" name="claim" value={claim} />
      <Words label="A question or an answer. Both of them read it." required />
    </ActionForm>
  );
}

export function CloseClaimForm({ id }: { id: string }) {
  return (
    <ActionForm action={closeClaim} submit="Close it" buttonClass={primary}>
      <input type="hidden" name="id" value={id} />
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-semibold">How did it end?</legend>
        {HOST_CLAIM_OUTCOMES.map((o) => (
          <label key={o} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="outcome" value={o} className="size-5 shrink-0" />
            {HOST_CLAIM_OUTCOME[o]}
          </label>
        ))}
      </fieldset>
      <Words label="Why. Both of them read it." required />
      <p className="text-sm text-muted">This only writes it down. No money moves.</p>
    </ActionForm>
  );
}

export function CloseReportForm({ id }: { id: string }) {
  return (
    <ActionForm action={closeReport} submit="Done" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
      <Words label="What you did. Only the team reads it." required />
    </ActionForm>
  );
}

export function HideReviewForm({ stay, side }: { stay: string; side: 'renter' | 'host' }) {
  return (
    <ActionForm action={hideReview} submit="Hide this review" buttonClass={plain}>
      <input type="hidden" name="stay" value={stay} />
      <input type="hidden" name="side" value={side} />
      <Words label="Why. Only the team reads it." maxLength={1000} required />
    </ActionForm>
  );
}

export function StartMoveOutForm({
  id,
  practice,
  by,
}: {
  id: string;
  practice: boolean;
  /** The last day, unless another one is given. */
  by: string;
}) {
  const [open, setOpen] = useState(false);
  const label = practice ? 'Practice a move-out' : 'Move everything out';
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`self-start ${plain}`}>
        {label}
      </button>
    );
  return (
    <ActionForm
      action={startMoveOut}
      submit={practice ? 'Start the practice' : 'Start, and tell everyone'}
      buttonClass={practice ? primary : danger}
      extra={
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Never mind
        </button>
      }
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="practice" value={practice ? 'yes' : 'no'} />
      <p>
        {practice
          ? 'The same steps and emails, which say that it is a practice. Nothing really moves.'
          : 'This pauses the host, calls off visits that bring things, and tells everyone who stores there to collect. What is left, we collect.'}
      </p>
      <Words
        label="Why. Everyone who stores there reads it."
        name="reason"
        maxLength={1000}
        required
      />
      <Field label="Collect by" name="collect_by" type="date" defaultValue={by} required />
    </ActionForm>
  );
}

/** We have it in our hands. */
export function FetchForm({
  moveOut,
  piece,
  places,
  practice,
}: {
  moveOut: string;
  piece: { id: string; bin: boolean; name: string; seal: string | null };
  places: PlaceRow[];
  practice: boolean;
}) {
  const [to, setTo] = useState('');
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`self-start ${plain}`}>
        We have {piece.name}
      </button>
    );
  return (
    <ActionForm
      action={fetchPiece}
      submit="Save"
      extra={
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Never mind
        </button>
      }
    >
      <input type="hidden" name="moveOut" value={moveOut} />
      <input type="hidden" name="piece" value={piece.id} />
      {piece.bin && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-semibold">
            {piece.seal ? `Is seal ${piece.seal} on it, and whole?` : 'Is it closed?'}
          </legend>
          {[
            ['yes', 'Yes'],
            ['no', 'No, it is broken, different or missing'],
          ].map(([value, label]) => (
            <label key={value} className="flex min-h-11 items-center gap-3">
              <input type="radio" name="whole" value={value} required className="size-5 shrink-0" />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      {practice ? (
        <p className="text-sm text-muted">A practice: it stays where it is.</p>
      ) : (
        <PlacePicker
          label="Where does it go?"
          placeholder="Choose a room or locker"
          name="to"
          places={places}
          value={to}
          onChange={setTo}
        />
      )}
      <Words label="How it looks, if something is wrong" maxLength={1000} />
    </ActionForm>
  );
}

export function EndMoveOutForm({ id, done }: { id: string; done: boolean }) {
  return (
    <div className="flex flex-wrap gap-3">
      {done && (
        <ActionForm action={endMoveOut} submit="Everything is out">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="off" value="no" />
        </ActionForm>
      )}
      {!done && (
        <ActionForm action={endMoveOut} submit="Call it off" buttonClass={plain}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="off" value="yes" />
        </ActionForm>
      )}
    </div>
  );
}
