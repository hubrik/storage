// What people usually hand over, to tap instead of type when booking a pickup. Each one counted is
// one thing on the pickup, because the driver puts one label on each.
import type { SizeCategory } from './intake-session';

export type PickupThing = {
  id: string;
  title: string;
  size?: SizeCategory;
  /** Comes from a place of their own, where it has its own page: always shown by its name. */
  fromHome?: boolean;
};

export type PickupChoice = {
  /** The name each thing gets until someone gives it a better one. */
  title: string;
  /** What the choice is called on the screen. */
  label: string;
  /** Only where the kind of thing settles it. A box can be any size. */
  size?: SizeCategory;
};

export const PICKUP_CHOICES: readonly PickupChoice[] = [
  { title: 'Box', label: 'Boxes' },
  { title: 'Plastic tote', label: 'Plastic totes' },
  { title: 'Bag', label: 'Bags' },
  { title: 'Suitcase', label: 'Suitcases' },
  { title: 'Bike', label: 'Bikes', size: 'large' },
  { title: 'Skis or snowboard', label: 'Skis or snowboards', size: 'large' },
  { title: 'Sports or camping gear', label: 'Sports or camping gear' },
  { title: 'Tire', label: 'Tires', size: 'large' },
  { title: 'Chair or small table', label: 'Chairs or small tables', size: 'large' },
  { title: 'Big furniture', label: 'Big furniture', size: 'oversized' },
  { title: 'TV or electronics', label: 'TVs or electronics' },
  { title: 'Something else', label: 'Something else' },
];

/** The most things one pickup can hold; the database refuses more. */
export const MAX_PICKUP_THINGS = 100;

/** A bike that is listed at home is that one bike, and not one of a number of bikes. */
const isOne = (thing: PickupThing, choice: PickupChoice): boolean =>
  !thing.fromHome && thing.title === choice.title;

export const countOf = (things: readonly PickupThing[], choice: PickupChoice): number =>
  things.filter((t) => isOne(t, choice)).length;

/** Things with a name of their own, such as ones typed for an earlier pickup. */
export const namedThings = (things: readonly PickupThing[]): PickupThing[] =>
  things.filter((t) => !PICKUP_CHOICES.some((c) => isOne(t, c)));

/**
 * One more of a choice. One taken off earlier comes back first: it may already be on our records,
 * and a second one would leave the first waiting for a pickup for ever.
 */
export function addOne(
  things: readonly PickupThing[],
  choice: PickupChoice,
  takenOff: readonly PickupThing[],
  newId: () => string,
): PickupThing[] {
  if (things.length >= MAX_PICKUP_THINGS) return [...things];
  const back = takenOff.find((t) => isOne(t, choice) && !things.some((now) => now.id === t.id));
  return [...things, back ?? { id: newId(), title: choice.title, size: choice.size }];
}

/** The one to take off for one fewer: the last one added. */
export const lastOf = (
  things: readonly PickupThing[],
  choice: PickupChoice,
): PickupThing | undefined => things.filter((t) => isOne(t, choice)).at(-1);
