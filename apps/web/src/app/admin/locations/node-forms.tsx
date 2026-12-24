'use client';
import { useActionState } from 'react';
import { CANADIAN_TIME_ZONES } from '@storage/core';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { addLocation, attachLabel, chooseFloor, deleteLocation, editLocation } from './actions';

type SiteDetails = {
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  timezone: string | null;
  pickup_weekdays: number[];
  pickup_notice_days: number | null;
  ebay_location_key: string | null;
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
type Kind = 'region' | 'site' | 'floor' | 'locker' | 'shelf' | 'bin' | 'spot';

const CHILD_KINDS: Record<Kind, Kind[]> = {
  region: ['site'],
  site: ['locker', 'floor', 'spot', 'bin'],
  floor: ['locker', 'spot', 'bin'],
  locker: ['shelf', 'spot', 'bin'],
  shelf: ['bin'],
  bin: [],
  spot: [],
};

const input = 'min-h-10 rounded-lg border border-line-strong bg-white px-2 text-sm';
const button =
  'min-h-10 rounded-lg bg-ink px-3 text-sm font-semibold text-white disabled:opacity-60';

/** A region is the top of the tree, so it has no parent to add it from. */
export function AddRegionForm({ first }: { first: boolean }) {
  const [state, add, adding] = useActionState<ActionResult, FormData>(addLocation, null);
  return (
    <form action={add} className="flex flex-wrap items-end gap-2 text-sm">
      <input type="hidden" name="parent_id" value="" />
      <input type="hidden" name="kind" value="region" />
      <input type="hidden" name="zone" value="" />
      <label className="flex flex-col gap-1 font-semibold">
        {first ? 'Name your first region' : 'New region'}
        <input name="name" required maxLength={60} placeholder="Kootenays" className={input} />
      </label>
      <button disabled={adding} className={button}>
        Add region
      </button>
      <FormMessage state={state} />
    </form>
  );
}

/** Attach a printed label. Stays on the page once there is one, to replace a damaged label. */
export function LabelForm({
  id,
  kind,
  name,
  code,
}: {
  id: string;
  kind: 'bin' | 'shelf' | 'spot';
  name: string;
  code: string | undefined;
}) {
  const [state, attach, attaching] = useActionState(attachLabel, null);
  return (
    <details className="mt-1 text-sm open:basis-full">
      <summary
        aria-label={`${code ? 'Replace' : 'Attach'} label for ${name}`}
        className={`inline-block min-h-8 cursor-pointer underline ${code ? 'text-muted' : 'font-semibold'}`}
      >
        {code ? 'Replace label' : 'Attach a label'}
      </summary>
      <form
        action={attach}
        className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-line bg-paper p-3"
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="kind" value={kind} />
        <p className="basis-full text-muted">
          {code
            ? `The label on ${name} is ${code}. A new one replaces it, and the old one stops working.`
            : `Take a blank printed label and type the code under its QR code.`}
        </p>
        <label className="flex flex-col gap-1 font-semibold">
          Code on the label
          <input
            name="code"
            required
            defaultValue={state?.typed}
            placeholder="K7MP Q2XZ"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className={`${input} font-mono`}
          />
        </label>
        <button disabled={attaching} className={button}>
          {code ? 'Replace label' : 'Attach label'}
        </button>
        <FormMessage state={state} />
      </form>
    </details>
  );
}

/** Say which floor of its site a locker or floor spot is on. */
function FloorForm({
  id,
  name,
  parentId,
  choices,
}: {
  id: string;
  name: string;
  parentId: string;
  choices: { id: string; name: string }[];
}) {
  const [state, choose, choosing] = useActionState<ActionResult, FormData>(chooseFloor, null);
  return (
    <form action={choose} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="flex flex-col gap-1 font-semibold">
        Floor
        <select key={parentId} name="floor" defaultValue={parentId} className={input}>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <button disabled={choosing} className={button}>
        Move {name}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function NodeForms({
  id,
  kind,
  name,
  zone,
  floorNumber,
  floors,
  site,
  isAdmin,
}: {
  id: string;
  kind: Kind;
  name: string;
  zone: string | null;
  floorNumber: number | null;
  /** For a locker or floor spot in a site with floors: where it is, and where it could be. */
  floors: { parentId: string; choices: { id: string; name: string }[] } | null;
  site: SiteDetails;
  isAdmin: boolean;
}) {
  const [addState, add, adding] = useActionState<ActionResult, FormData>(addLocation, null);
  const [editState, edit, editing] = useActionState<ActionResult, FormData>(editLocation, null);
  const [delState, del, deleting] = useActionState<ActionResult, FormData>(deleteLocation, null);
  const childKinds = CHILD_KINDS[kind];

  return (
    <details className="mt-1 text-sm open:basis-full">
      <summary className="inline-block min-h-8 cursor-pointer text-muted underline">
        Edit {name}
      </summary>
      <div className="mt-2 flex flex-col gap-3 rounded-lg border border-line bg-paper p-3">
        <form action={edit} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <label className="flex flex-col gap-1 font-semibold">
            Name
            <input name="name" defaultValue={name} required className={input} />
          </label>
          {kind === 'shelf' && (
            <label className="flex flex-col gap-1 font-semibold">
              Zone
              <select name="zone" defaultValue={zone ?? ''} className={input}>
                <option value="">None</option>
                <option value="front">Front pick shelf</option>
                <option value="back">Back</option>
              </select>
            </label>
          )}
          {kind === 'floor' && (
            <label className="flex flex-col gap-1 font-semibold">
              Floor number (1 is the main floor, 0 or less is below it)
              <input
                name="floor_number"
                type="number"
                min={-20}
                max={200}
                required
                defaultValue={floorNumber ?? 1}
                className={`${input} w-24`}
              />
            </label>
          )}
          {kind === 'site' && (
            <>
              <p className="basis-full text-muted">
                Buyers see this address, phone and email on their order page and receipt. The shop
                shows the city.
              </p>
              <label className="flex grow flex-col gap-1 font-semibold">
                Street address
                <input
                  name="address"
                  defaultValue={site.address ?? ''}
                  maxLength={300}
                  autoComplete="off"
                  className={input}
                />
              </label>
              <label className="flex flex-col gap-1 font-semibold">
                City
                <input
                  name="city"
                  defaultValue={site.city ?? ''}
                  maxLength={80}
                  autoComplete="off"
                  className={input}
                />
              </label>
              <label className="flex flex-col gap-1 font-semibold">
                Phone
                <input
                  name="phone"
                  type="tel"
                  defaultValue={site.phone ?? ''}
                  maxLength={40}
                  autoComplete="off"
                  className={input}
                />
              </label>
              <label className="flex flex-col gap-1 font-semibold">
                Email
                <input
                  name="email"
                  type="email"
                  defaultValue={site.email ?? ''}
                  maxLength={200}
                  autoComplete="off"
                  className={input}
                />
              </label>
              <p className="basis-full text-muted">
                Customers can use the site once it has a time zone. Collection times are set on the
                clock there.
              </p>
              <label className="flex flex-col gap-1 font-semibold">
                Time zone
                <select name="timezone" defaultValue={site.timezone ?? ''} className={input}>
                  {!site.timezone && <option value="">Pick one</option>}
                  {CANADIAN_TIME_ZONES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="basis-full">
                <legend className="font-semibold">Pickup days</legend>
                <p className="text-muted">Tick every day drivers go out. None means no pickups.</p>
                <input type="hidden" name="pickup_weekdays" value="" />
                <div className="mt-1 flex flex-wrap gap-x-4">
                  {WEEKDAYS.map((day, i) => (
                    <label key={day} className="flex min-h-10 items-center gap-2">
                      <input
                        type="checkbox"
                        name="pickup_weekdays"
                        value={i}
                        defaultChecked={site.pickup_weekdays.includes(i)}
                        className="size-5"
                      />
                      {day}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="flex flex-col gap-1 font-semibold">
                Days ahead to book
                <input
                  name="pickup_notice_days"
                  type="number"
                  min={0}
                  max={30}
                  required
                  defaultValue={site.pickup_notice_days ?? 1}
                  className={`${input} w-24`}
                />
              </label>
              <label className="flex flex-col gap-1 font-semibold">
                eBay location key
                <input
                  name="ebay_location_key"
                  defaultValue={site.ebay_location_key ?? ''}
                  maxLength={36}
                  autoComplete="off"
                  className={input}
                />
              </label>
            </>
          )}
          <button disabled={editing} className={button}>
            Save
          </button>
          <FormMessage state={editState} />
        </form>

        {floors && <FloorForm id={id} name={name} {...floors} />}

        {childKinds.length > 0 && (
          <form action={add} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="parent_id" value={id} />
            <label className="flex flex-col gap-1 font-semibold">
              Add
              <select name="kind" className={input}>
                {childKinds.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-semibold">
              Name
              <input name="name" required placeholder="B-41" className={input} />
            </label>
            <label className="flex flex-col gap-1 font-semibold">
              How many
              <input
                name="count"
                type="number"
                min={1}
                max={100}
                defaultValue={1}
                className={`${input} w-20`}
              />
            </label>
            <input type="hidden" name="zone" value="" />
            <button disabled={adding} className={button}>
              Add
            </button>
            <FormMessage state={addState} />
          </form>
        )}

        {isAdmin && (
          <form action={del} className="flex items-center gap-2">
            <input type="hidden" name="id" value={id} />
            <button
              disabled={deleting}
              className="min-h-10 rounded-lg border border-danger px-3 text-sm font-semibold text-danger"
            >
              Remove {name}
            </button>
            <FormMessage state={delState} />
          </form>
        )}
      </div>
    </details>
  );
}
