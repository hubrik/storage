'use client';
import type { HostForm } from '@storage/api';
import {
  HOST_WEEK,
  HOST_PRICE,
  HOST_PRICES,
  priceText,
  RIGHT_TO_USE,
  RIGHTS_TO_USE,
  type HostHours,
  type HostPrices,
  type PlaceRow,
} from '@storage/core';
import { useState, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { PlacePicker } from '@/components/place-picker';
import { ActionForm, control, danger, Field, plain } from '@/components/action-form';
import {
  addHelper,
  answer,
  pause,
  removeHelper,
  saveHost,
  saveListing,
  saveTimes,
  secondLook,
  stopNow,
  withdraw,
} from './actions';

function Words({
  label,
  hint,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      {hint && <span className="font-normal text-muted">{hint}</span>}
      <textarea rows={3} {...props} className={`${control} py-2`} />
    </label>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-display text-lg font-bold">{title}</legend>
      {hint && <p className="text-sm text-muted">{hint}</p>}
      {children}
    </fieldset>
  );
}

export function HostApplicationForm({
  start,
  places,
  suggested,
  maxBins,
  applied,
  checked,
}: {
  start: HostForm;
  /** What they can offer. */
  places: PlaceRow[];
  suggested: HostPrices;
  maxBins: number;
  /** They have applied already, and change it. */
  applied: boolean;
  /** Approved: the space, the address and the keys stay as they were checked. */
  checked: boolean;
}) {
  const [space, setSpace] = useState(
    places.some((p) => p.allowed && p.id === start.location_id) ? start.location_id : '',
  );
  return (
    <ActionForm action={saveHost} submit={applied ? 'Save' : 'Send my application'}>
      <input type="hidden" name="applied" value={applied ? 'yes' : 'no'} />
      {checked ? (
        <>
          <p className="text-sm text-muted">
            The space, the address and who has a key were checked. Ask us to change them.
          </p>
          <input type="hidden" name="location_id" value={start.location_id} />
          <input type="hidden" name="address" value={start.address} />
          <input type="hidden" name="right_to_use" value={start.right_to_use} />
          <input type="hidden" name="key_holders" value={start.key_holders} />
        </>
      ) : (
        <Group title="The space">
          <PlacePicker
            label="Which space do you offer?"
            placeholder="Choose an area or locker"
            name="location_id"
            places={places}
            value={space}
            onChange={setSpace}
          />
          <Field
            label="Address"
            name="address"
            defaultValue={start.address}
            required
            maxLength={300}
            autoComplete="street-address"
          />
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Do you own or rent it?
            <select name="right_to_use" defaultValue={start.right_to_use} className={control}>
              {RIGHTS_TO_USE.map((r) => (
                <option key={r} value={r}>
                  {RIGHT_TO_USE[r]}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Who else has a key? Leave empty if nobody does."
            name="key_holders"
            defaultValue={start.key_holders}
            maxLength={500}
          />
        </Group>
      )}
      <Group title="What people should know">
        <Words
          label="About the space"
          hint="Dry, heated, how it locks, stairs, pets, smoke."
          name="about"
          defaultValue={start.about}
          required
          maxLength={2000}
        />
        <Words
          label="When people can come"
          hint="For example: Saturdays from 9 to 12, and Tuesday evenings."
          name="times"
          rows={2}
          defaultValue={start.times}
          required
          maxLength={500}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={`How many bins fit? At most ${maxBins}.`}
            name="bins_max"
            type="number"
            min={1}
            max={Math.max(maxBins, start.bins_max)}
            defaultValue={start.bins_max}
            required
          />
          <Field
            label="How many large things fit?"
            name="large_max"
            type="number"
            min={0}
            max={100}
            defaultValue={start.large_max}
            required
          />
        </div>
      </Group>
      <Group
        title="Your prices"
        hint="You set them. We filled in what we charge ourselves, as a suggestion."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {HOST_PRICES.map((key) => (
            <Field
              key={key}
              label={`${HOST_PRICE[key].label} ($)`}
              name={key}
              inputMode="decimal"
              defaultValue={priceText(start[key])}
              placeholder={priceText(suggested[key])}
              required
            />
          ))}
        </div>
      </Group>
    </ActionForm>
  );
}

export function SecondLookForm() {
  return (
    <ActionForm action={secondLook} submit="Ask us to look again" buttonClass={plain}>
      <Words label="What should we look at again?" name="note" required maxLength={2000} />
    </ActionForm>
  );
}

export function PauseForm({ paused }: { paused: boolean }) {
  return (
    <ActionForm action={pause} submit={paused ? 'Start again' : 'Take a break'} buttonClass={plain}>
      <input type="hidden" name="on" value={paused ? 'no' : 'yes'} />
    </ActionForm>
  );
}

export function WithdrawForm({ host }: { host: boolean }) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`self-start ${plain}`}>
        {host ? 'Stop being a host' : 'Withdraw my application'}
      </button>
    );
  return (
    <ActionForm
      action={withdraw}
      submit={host ? 'Yes, stop' : 'Yes, withdraw it'}
      buttonClass={danger}
      extra={
        <button type="button" onClick={() => setSure(false)} className={plain}>
          Keep it
        </button>
      }
    >
      <p>
        We remove the address and who has a key. If you want to be a host later, you apply again and
        we check everything again.
      </p>
    </ActionForm>
  );
}

export function TimesForm({ opening }: { opening: HostHours[] }) {
  return (
    <ActionForm action={saveTimes} submit="Save the times" buttonClass={plain}>
      <div className="flex flex-col gap-2">
        {HOST_WEEK.map(({ weekday, name }) => {
          const day = opening.find((h) => h.weekday === weekday);
          return (
            <div
              key={weekday}
              role="group"
              aria-label={name}
              className="grid grid-cols-[6.5rem_1fr_auto_1fr] items-center gap-2"
            >
              <span className="font-semibold">{name}</span>
              <input
                type="time"
                name={`opens_${weekday}`}
                aria-label={`${name}, from`}
                defaultValue={day?.opens}
                className={`${control} min-w-0`}
              />
              <span className="text-sm">to</span>
              <input
                type="time"
                name={`closes_${weekday}`}
                aria-label={`${name}, until`}
                defaultValue={day?.closes}
                className={`${control} min-w-0`}
              />
            </div>
          );
        })}
      </div>
    </ActionForm>
  );
}

export function AddHelperForm() {
  return (
    <ActionForm action={addHelper} submit="Add a helper" buttonClass={plain}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Their name" name="name" required maxLength={120} autoComplete="off" />
        <Field label="Their email" name="email" type="email" required autoComplete="off" />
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

export function ListingForm({ area, intro }: { area: string; intro: string }) {
  return (
    <ActionForm action={saveListing} submit="Save what people read" buttonClass={plain}>
      <Field
        label="Part of town"
        name="area"
        placeholder="Uphill, Nelson"
        defaultValue={area}
        required
        maxLength={80}
      />
      <Words
        label="A few words about the space"
        hint="Without the address. For example: a dry, heated basement, no smoke, one cat upstairs."
        name="intro"
        defaultValue={intro}
        required
        maxLength={500}
      />
    </ActionForm>
  );
}

/** Yes or no to someone who wants to bring things. */
export function AnswerForm({ visit, renter }: { visit: string; renter: string }) {
  const [refusing, setRefusing] = useState(false);
  if (refusing)
    return (
      <ActionForm
        action={answer}
        submit="Send the no"
        extra={
          <button type="button" onClick={() => setRefusing(false)} className={plain}>
            Not yet
          </button>
        }
      >
        <input type="hidden" name="visit" value={visit} />
        <input type="hidden" name="yes" value="no" />
        <Words
          label="Why not? They read it. You may leave it empty."
          name="words"
          maxLength={1000}
        />
      </ActionForm>
    );
  return (
    <ActionForm
      action={answer}
      submit={`Yes, ${renter} can come`}
      extra={
        <button type="button" onClick={() => setRefusing(true)} className={plain}>
          No
        </button>
      }
    >
      <input type="hidden" name="visit" value={visit} />
      <input type="hidden" name="yes" value="yes" />
    </ActionForm>
  );
}

/** Something happened, and everything has to leave. */
export function StopForm() {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`self-start ${plain}`}>
        I have to stop at once
      </button>
    );
  return (
    <ActionForm
      action={stopNow}
      submit="Tell STOR.IST"
      buttonClass={danger}
      extra={
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Never mind
        </button>
      }
    >
      <p>
        For an emergency, such as a flood or illness. We call you, tell the people who store with
        you, and collect what they cannot. In danger, call 911 first.
      </p>
      <Words label="What happened?" name="words" required maxLength={1000} />
    </ActionForm>
  );
}
