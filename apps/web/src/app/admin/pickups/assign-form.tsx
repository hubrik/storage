'use client';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { assignDriver } from './actions';

export function AssignForm({
  pickupId,
  driverId,
  drivers,
}: {
  pickupId: string;
  driverId: string | null;
  drivers: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(assignDriver, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="pickup_id" value={pickupId} />
      <label className="sr-only" htmlFor={`driver-${pickupId}`}>
        Driver
      </label>
      <select
        id={`driver-${pickupId}`}
        name="driver_id"
        defaultValue={driverId ?? ''}
        className="min-h-10 rounded-lg border border-line-strong bg-white px-2 text-sm"
      >
        <option value="">No driver</option>
        {drivers.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={pending}
        className="min-h-10 rounded-lg bg-ink px-3 text-sm font-semibold text-white disabled:opacity-60"
      >
        Save
      </button>
      <FormMessage state={state} />
    </form>
  );
}
