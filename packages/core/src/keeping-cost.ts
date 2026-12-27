import { z } from 'zod';
import type { Cents } from './money';
import { settingsSchema } from './settings';

/** The prices anyone may see. The live values come from the `settings` table. */
export const publicPricesSchema = settingsSchema.pick({
  bin_price_cents: true,
  shelf_price_cents: true,
  oversized_price_cents: true,
  intake_fee_cents: true,
  bin_intake_fee_cents: true,
  commission_rate_bps: true,
});
export type PublicPrices = z.infer<typeof publicPricesSchema>;

/** Where a thing goes, which decides what it costs: in a bin, on a shelf by itself, or on the floor. */
export type KeptIn = 'bin' | 'shelf' | 'spot';

export type KeepingCost = {
  /** Each month, for the bins, the things on a shelf and the ones on the floor. */
  bin: Cents;
  shelf: Cents;
  spot: Cents;
  monthly: Cents;
  /** Once, when we collect: a fee for each bin we pack, and for each thing outside one. */
  once: Cents;
};

/** What it costs to keep this many bins, things on a shelf and things on the floor. */
export function keepingCost(count: Record<KeptIn, number>, prices: PublicPrices): KeepingCost {
  const bin = count.bin * prices.bin_price_cents;
  const shelf = count.shelf * prices.shelf_price_cents;
  const spot = count.spot * prices.oversized_price_cents;
  return {
    bin,
    shelf,
    spot,
    monthly: bin + shelf + spot,
    once:
      count.bin * prices.bin_intake_fee_cents +
      (count.shelf + count.spot) * prices.intake_fee_cents,
  };
}

/** The part of a sale its owner keeps, such as "70%". */
export const ownerShare = (prices: Pick<PublicPrices, 'commission_rate_bps'>): string =>
  `${(10000 - prices.commission_rate_bps) / 100}%`;
