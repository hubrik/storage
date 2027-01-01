'use client';
import type { TrustStay } from '@storage/api';
import {
  claimKindsFor,
  claimNeedsThings,
  HOST_CLAIM_KIND,
  HOST_CLAIM_WORDS,
  HOST_REVIEW_WORDS,
  starWords,
  type HostClaimKind,
} from '@storage/core';
import { useState, type TextareaHTMLAttributes } from 'react';
import { ActionForm, control, danger, Field, plain } from '@/components/action-form';
import { HostPhotos } from '@/components/host-photos';
import { useOnce } from '@/components/use-once';
import { Opens } from '../forms';
import { addNote, block, openClaim, report, review, withdraw } from './actions';

const pill =
  'flex min-h-11 cursor-pointer items-center rounded-lg border border-line-strong bg-white px-3 has-checked:border-green has-checked:bg-green-tint has-focus-visible:outline-2';

function Words({
  label,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <textarea name="words" rows={3} maxLength={2000} {...props} className={`${control} py-2`} />
    </label>
  );
}

export function ClaimForm({ me, stay: s }: { me: string; stay: TrustStay }) {
  const [kind, setKind] = useState<HostClaimKind>();
  const send = useOnce(openClaim, 'once');
  return (
    <Opens label="Something is wrong" back="Never mind">
      {(close) => (
        <ActionForm action={send} submit="Send it" extra={close}>
          <input type="hidden" name="stay" value={s.id} />
          <p>{HOST_CLAIM_WORDS}</p>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">What is wrong?</legend>
            <div className="flex flex-wrap gap-2">
              {claimKindsFor(s.you).map((k) => (
                <label key={k} className={pill}>
                  <input
                    type="radio"
                    name="kind"
                    value={k}
                    checked={k === kind}
                    onChange={() => setKind(k)}
                    className="sr-only"
                  />
                  {HOST_CLAIM_KIND[k]}
                </label>
              ))}
            </div>
          </fieldset>
          {kind && claimNeedsThings(kind) && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">Which things?</legend>
              <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
                {s.things.map((t) => (
                  <li key={t.id}>
                    <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-white px-4 py-2 has-checked:border-green has-checked:bg-green-tint">
                      <input type="checkbox" name="item" value={t.id} className="size-5 shrink-0" />
                      <span className="min-w-0 break-words">{t.title}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          <Words label={`What happened? ${s.other} reads it too.`} />
          <HostPhotos me={me} hint="Of what is wrong, and of the seal." alt="of what is wrong" />
          <Field
            label="What do you ask for, in dollars? You may leave it empty. Only we see it."
            name="asks"
            inputMode="decimal"
          />
        </ActionForm>
      )}
    </Opens>
  );
}

export function NoteForm({ me, claim, other }: { me: string; claim: string; other: string }) {
  const send = useOnce(addNote, 'once');
  return (
    <ActionForm action={send} submit="Add it" buttonClass={plain}>
      <input type="hidden" name="claim" value={claim} />
      <Words label={`Add what you know. ${other} and we read it.`} />
      <HostPhotos me={me} hint="Photos help us to decide." alt="you add" />
    </ActionForm>
  );
}

export function WithdrawForm({ claim }: { claim: string }) {
  return (
    <Opens label="Take it back" back="Keep it">
      {(close) => (
        <ActionForm action={withdraw} submit="Yes, take it back" buttonClass={danger} extra={close}>
          <input type="hidden" name="claim" value={claim} />
          <p>Take it back? We stop looking at it.</p>
        </ActionForm>
      )}
    </Opens>
  );
}

export function ReviewForm({ stay: s }: { stay: TrustStay }) {
  return (
    <Opens label={s.review ? 'Change your review' : `Review ${s.other}`} back="Never mind">
      {(close) => (
        <ActionForm action={review} submit="Save the review" extra={close}>
          <input type="hidden" name="stay" value={s.id} />
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">How was it?</legend>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className={pill}>
                  <input
                    type="radio"
                    name="stars"
                    value={n}
                    defaultChecked={s.review?.stars === n}
                    className="sr-only"
                  />
                  {starWords(n)}
                </label>
              ))}
            </div>
          </fieldset>
          <Words
            label="A few words. You may leave it empty."
            defaultValue={s.review?.words ?? ''}
            maxLength={1000}
          />
          <p className="text-sm text-muted">
            {HOST_REVIEW_WORDS} {s.you === 'renter' && 'People who look for a host read it too.'}
          </p>
        </ActionForm>
      )}
    </Opens>
  );
}

export function ReportForm({ stay: s }: { stay: TrustStay }) {
  const send = useOnce(report, 'once');
  return (
    <Opens label={`Report ${s.other}`} back="Never mind">
      {(close) => (
        <ActionForm action={send} submit="Send the report" buttonClass={danger} extra={close}>
          <input type="hidden" name="stay" value={s.id} />
          <p>For something that is not okay. Only we read it. In danger, call 911 first.</p>
          <Words label="What happened?" />
          {!s.blocked && (
            <label className="flex min-h-11 items-center gap-3 font-semibold">
              <input type="checkbox" name="block" className="size-5 shrink-0" />
              Block {s.other} as well
            </label>
          )}
        </ActionForm>
      )}
    </Opens>
  );
}

export function BlockForm({ stay: s }: { stay: TrustStay }) {
  if (s.blocked)
    return (
      <ActionForm action={block} submit={`Stop blocking ${s.other}`} buttonClass={plain}>
        <input type="hidden" name="stay" value={s.id} />
        <input type="hidden" name="on" value="no" />
      </ActionForm>
    );
  return (
    <Opens label={`Block ${s.other}`} back="Never mind">
      {(close) => (
        <ActionForm action={block} submit="Yes, block them" buttonClass={danger} extra={close}>
          <input type="hidden" name="stay" value={s.id} />
          <input type="hidden" name="on" value="yes" />
          <p>
            You cannot book each other any more. What is stored now stays, and can be collected. We
            do not tell {s.other}.
          </p>
        </ActionForm>
      )}
    </Opens>
  );
}
