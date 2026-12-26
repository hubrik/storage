import { z } from 'zod';

/** Prices and rules; the live values come from the `settings` table, never constants. */
export const settingsSchema = z.object({
  bin_price_cents: z.number().int().nonnegative(),
  oversized_price_cents: z.number().int().nonnegative(),
  shelf_price_cents: z.number().int().nonnegative(),
  intake_fee_cents: z.number().int().nonnegative(),
  bin_intake_fee_cents: z.number().int().nonnegative(),
  commission_rate_bps: z.number().int().min(0).max(10000),
  payout_minimum_cents: z.number().int().nonnegative(),
  return_window_days: z.number().int().nonnegative(),
  prorate_rentals: z.boolean(),
  storage_tax_rate_bps: z.number().int().min(0).max(10000),
  sales_tax_rate_bps: z.number().int().min(0).max(10000),
  minimum_price_cents: z.number().int().min(100),
  card_required: z.boolean(),
  privacy_email: z.email().nullable(),
  photo_suggestions: z.boolean(),
  ai_suggestions_per_day: z.number().int().min(1).max(10000),
  pickup_photo_lists: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;
