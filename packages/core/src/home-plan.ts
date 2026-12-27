// What someone can list at home: some of it is free, and a monthly plan has no limit.
import { z } from 'zod';

/** What anyone may see before they sign in. The live values come from the `settings` table. */
export const publicHomePlanSchema = z.object({
  home_plan_price_cents: z.number().int(),
  free_rooms: z.number().int(),
  free_things: z.number().int(),
});
export type PublicHomePlan = z.infer<typeof publicHomePlanSchema>;

/** The monthly plan in the App Store: its product id in App Store Connect. It never changes. */
export const APPLE_PLAN_PRODUCT = 'ist.stor.customer.unlimited.monthly';
/** Where someone stops what they pay Apple for, or changes how they pay. Opens Settings on an iPhone. */
export const APPLE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions';

export type HomePlan = {
  /** They pay for the plan, or an admin gave it to them. */
  unlimited: boolean;
  rooms: number;
  things: number;
  free_rooms: number;
  free_things: number;
  /** A month of the plan: what they pay, or would pay. */
  price_cents: number;
  /** Of the plan they pay for. Null without one. */
  status: 'trialing' | 'active' | 'past_due' | null;
  paid_until: string | null;
  /** It ends then, and does not renew. */
  cancels: boolean;
  /** Where it is paid: on the website, or to Apple in the iPhone app. Null without a plan. */
  source: 'web' | 'apple' | null;
  /** Of the price. Apple can charge in another one. */
  currency: string;
};

export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** How many more things fit on the list. Null: no limit. */
export const thingsLeft = (p: HomePlan): number | null =>
  p.unlimited ? null : Math.max(0, p.free_things - p.things);

/** A whole place, such as a cabin. As many as rooms. */
export const canAddPlace = (p: HomePlan, places: number): boolean =>
  p.unlimited || places < p.free_rooms;

export const canAddRoom = (p: HomePlan): boolean => p.unlimited || p.rooms < p.free_rooms;

/** "1 of 1 room and 12 of 50 things", or without the limits when there are none. */
export const usedLine = (p: HomePlan): string =>
  p.unlimited
    ? `${count(p.rooms, 'area')} and ${count(p.things, 'thing')}`
    : `${p.rooms} of ${count(p.free_rooms, 'area')} and ${p.things} of ${count(p.free_things, 'thing')}`;
