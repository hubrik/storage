'use client';
import type { PayRate, Shift, StaffMember } from '@storage/api';
import { dateIn, OFFICE_TZ, TEAM_ROLE_HELP, TEAM_ROLES, ROLE_LABELS } from '@storage/core';
import {
  startTransition,
  useActionState,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import {
  add,
  markPaid,
  remove,
  saveDetails,
  saveJob,
  saveRate,
  shift as saveShift,
  undoPaid,
} from './actions';

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;
type SiteOption = { id: string; name: string };

const control = 'min-h-11 rounded-lg border bg-white px-3 font-normal';
const primary = 'min-h-11 rounded-xl bg-ink px-4 font-semibold text-white disabled:opacity-60';
const plain =
  'min-h-11 rounded-xl border border-field bg-white px-4 font-semibold disabled:opacity-60';
const danger = 'min-h-11 rounded-xl bg-danger px-4 font-semibold text-white disabled:opacity-60';

/** A form that keeps what was typed when the server refuses it. */
function ActionForm({
  action,
  children,
  submit,
  buttonClass = primary,
  extra,
}: {
  action: Action;
  children?: ReactNode;
  submit: string;
  buttonClass?: string;
  extra?: ReactNode;
}) {
  const [state, run, pending] = useActionState<ActionResult, FormData>(action, null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => run(data));
      }}
      className="flex flex-col gap-4"
    >
      {children}
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className={buttonClass}>
          {submit}
        </button>
        {extra}
      </div>
    </form>
  );
}

function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input {...props} className={control} />
    </label>
  );
}

function RoleField({ value }: { value: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      Role
      <select name="role" defaultValue={value} className={control}>
        {TEAM_ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}: {TEAM_ROLE_HELP[r].toLowerCase()}
          </option>
        ))}
      </select>
    </label>
  );
}

function SiteField({ sites, value }: { sites: SiteOption[]; value: string | null }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      Usual site
      <select name="site_id" defaultValue={value ?? ''} className={control}>
        <option value="">Any site</option>
        {sites.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

const two = 'grid gap-4 sm:grid-cols-2';

export function AddStaffForm({ sites }: { sites: SiteOption[] }) {
  return (
    <ActionForm action={add} submit="Add to the team">
      <div className={two}>
        <Field label="Name" name="full_name" autoComplete="off" maxLength={120} required />
        <Field label="Work email" name="email" type="email" autoComplete="off" required />
        <Field label="Phone (optional)" name="phone" type="tel" autoComplete="off" maxLength={30} />
        <SiteField sites={sites} value={sites.length === 1 ? sites[0]!.id : null} />
      </div>
      <RoleField value="staff" />
      <p className="text-sm text-muted">
        They get an email that says how to sign in. An email that a customer uses here cannot be a
        work email too.
      </p>
    </ActionForm>
  );
}

export function DetailsForm({ member }: { member: StaffMember }) {
  return (
    <ActionForm action={saveDetails} submit="Save details">
      <input type="hidden" name="profile_id" value={member.profile_id} />
      <div className={two}>
        <Field
          label="Name"
          name="full_name"
          defaultValue={member.profile.full_name ?? ''}
          maxLength={120}
        />
        <Field
          label="Phone"
          name="phone"
          type="tel"
          defaultValue={member.profile.phone ?? ''}
          maxLength={30}
        />
      </div>
      <Field
        label="Home address"
        name="address"
        defaultValue={member.address ?? ''}
        maxLength={300}
      />
      <div className={two}>
        <Field
          label="Emergency contact"
          name="emergency_name"
          defaultValue={member.emergency_name ?? ''}
          maxLength={120}
        />
        <Field
          label="Emergency phone"
          name="emergency_phone"
          type="tel"
          defaultValue={member.emergency_phone ?? ''}
          maxLength={30}
        />
      </div>
    </ActionForm>
  );
}

export function JobForm({ member, sites }: { member: StaffMember; sites: SiteOption[] }) {
  return (
    <ActionForm action={saveJob} submit="Save job">
      <input type="hidden" name="profile_id" value={member.profile_id} />
      <RoleField value={member.profile.role} />
      <div className={two}>
        <SiteField sites={sites} value={member.site_id} />
        <Field label="Started on" name="started_on" type="date" defaultValue={member.started_on} />
      </div>
    </ActionForm>
  );
}

const amount = (cents: number | undefined) => (cents ? (cents / 100).toFixed(2) : '');

export function RateForm({
  profileId,
  rate,
  from,
}: {
  profileId: string;
  rate: PayRate | undefined;
  from: string;
}) {
  return (
    <ActionForm action={saveRate} submit="Save pay rate">
      <input type="hidden" name="profile_id" value={profileId} />
      <div className={two}>
        <Field
          label="Dollars per hour"
          name="hourly"
          inputMode="decimal"
          placeholder="0"
          defaultValue={amount(rate?.hourly_cents)}
        />
        <Field
          label="Dollars per pickup"
          name="per_pickup"
          inputMode="decimal"
          placeholder="0"
          defaultValue={amount(rate?.per_pickup_cents)}
        />
        <Field
          label="Fixed dollars each pay period"
          name="per_period"
          inputMode="decimal"
          placeholder="0"
          defaultValue={amount(rate?.per_period_cents)}
        />
        <Field label="From" name="from" type="date" defaultValue={from} />
      </div>
      <p className="text-sm text-muted">
        Fill in one or mix them. Leave the rest empty. Days before the start date keep the old rate.
      </p>
    </ActionForm>
  );
}

const clock = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: OFFICE_TZ,
  }).format(new Date(iso));

/** Correct a shift, or add one when none is given. */
export function ShiftForm({ profileId, shift }: { profileId: string; shift?: Shift }) {
  // A new id for each shift added, so that a repeated press does not add it twice.
  const [newId, setNewId] = useState('');
  return (
    <ActionForm
      action={async (prev, form) => {
        const id = shift?.id ?? (newId || crypto.randomUUID());
        form.set('id', id);
        const result = await saveShift(prev, form);
        if (!shift) setNewId(result?.ok ? '' : id);
        return result;
      }}
      submit={shift ? 'Save shift' : 'Add shift'}
      extra={
        shift && (
          <button type="submit" name="intent" value="delete" className={plain}>
            Delete shift
          </button>
        )
      }
    >
      <input type="hidden" name="profile_id" value={profileId} />
      <div className="grid gap-4 sm:grid-cols-4">
        <Field
          label="Day"
          name="date"
          type="date"
          defaultValue={shift && dateIn(OFFICE_TZ, new Date(shift.started_at))}
        />
        <Field
          label="From"
          name="start"
          type="time"
          defaultValue={shift && clock(shift.started_at)}
        />
        <Field
          label="To"
          name="end"
          type="time"
          defaultValue={shift?.ended_at ? clock(shift.ended_at) : undefined}
        />
        <Field
          label="Break, in minutes"
          name="break_minutes"
          type="number"
          min={0}
          max={600}
          defaultValue={shift?.break_minutes ?? 0}
        />
      </div>
    </ActionForm>
  );
}

export function PaidForm({
  profileId,
  periodStart,
  total,
}: {
  profileId: string;
  periodStart: string;
  total: number;
}) {
  return (
    <ActionForm action={markPaid} submit="Record as paid">
      <input type="hidden" name="profile_id" value={profileId} />
      <input type="hidden" name="period_start" value={periodStart} />
      <input type="hidden" name="seen" value={total} />
      <details>
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">
          Add or take off an amount
        </summary>
        <div className="mt-2 grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Change
            <select name="sign" defaultValue="add" className={control}>
              <option value="add">Add</option>
              <option value="take">Take off</option>
            </select>
          </label>
          <Field label="Dollars" name="adjustment" inputMode="decimal" placeholder="0" />
          <Field label="What for" name="note" maxLength={300} placeholder="Overtime, fuel…" />
        </div>
      </details>
    </ActionForm>
  );
}

export function UndoPaidForm({ id }: { id: string }) {
  return (
    <ActionForm action={undoPaid} submit="Undo" buttonClass={plain}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}

export function RemoveForm({ profileId, name }: { profileId: string; name: string }) {
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Remove {name}…</summary>
      <div className="mt-2 flex flex-col gap-3">
        <p className="text-sm">
          They lose access to the staff app and the back office right away, are clocked out, and
          pickups they still had go back to having no driver. Their hours, pay and scans stay. You
          can add them again later with the same email.
        </p>
        <ActionForm action={remove} submit="Yes, remove from the team" buttonClass={danger}>
          <input type="hidden" name="profile_id" value={profileId} />
        </ActionForm>
      </div>
    </details>
  );
}
