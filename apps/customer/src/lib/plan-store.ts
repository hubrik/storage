// Buying the monthly plan. Only the iPhone app sells it, through Apple: see plan-store.ios.ts.
// Anywhere else the app may not sell it, or say where to buy it.
import type { PurchaseResult } from '@storage/api';

export type PlanStore = {
  /** As the App Store writes it, such as "$15.00". Not there yet, or it could not be loaded. */
  price?: string;
  loading: boolean;
  busy: 'buy' | 'restore' | null;
  result: PurchaseResult | null;
  buy: () => void;
  restore: () => void;
};

export const SELLS_PLAN = false;

export function usePlanStore(_customerId: string | undefined, _onChange: () => void): PlanStore {
  return { loading: false, busy: null, result: null, buy: () => {}, restore: () => {} };
}
