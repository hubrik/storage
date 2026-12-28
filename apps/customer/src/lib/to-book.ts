// The list made under Add stuff, on its way to the booking of a pickup. It stays on that tab until it
// is booked, so going back loses nothing.
import type { PickupThing } from '@storage/core';

export type ToBook = {
  things: PickupThing[];
  /** They are booked. Sends their photos, and returns how many were not sent. */
  booked: (ids: readonly string[]) => Promise<number>;
};

let list: ToBook | undefined;
export const setToBook = (next: ToBook | undefined) => {
  list = next;
};
export const getToBook = () => list;
