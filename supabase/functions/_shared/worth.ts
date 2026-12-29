// What a thing would sell for second-hand, asked for in the same way wherever Claude is asked.
import { z } from 'npm:zod@4';

export const worthField = z
  .number()
  .nullable()
  .describe(
    'What the whole entry would sell for second-hand, in whole Canadian dollars. 0 when nobody would pay for it. Null only when you cannot tell what kind of thing it is',
  );

export const replacementField = z
  .number()
  .nullable()
  .describe(
    'What it would cost to buy the whole entry again, new, in whole Canadian dollars. Null when you cannot tell what kind of thing it is, or when it cannot be bought again, such as a family photo',
  );

export const REPLACEMENT_RULES = `- The replacement cost is what a shop in Canada asks today for the same thing, new, before tax. When it is no longer made, take the nearest one sold now. When the brand and model are not known, take an ordinary one of its kind. For a set or several of the same, give the cost of all of them together.`;

export const WORTH_RULES = `- Estimate what each thing would sell for second-hand to a local buyer in a small town in British Columbia, Canada: used, not new, and never the price in a shop. Go by the brand and model when they are known. When they are not, take an ordinary one of its kind in fair condition. For a set or several of the same, give the price of all of them together.
- The owner sees these added up as what their things are worth, so stay realistic and do not flatter. Most household things are worth less than people hope.`;

/** In cents, or null when there is none: nothing costs $0 to buy again. */
export const readReplacement = (dollars: number | null | undefined) => readWorth(dollars) || null;

/** In cents, or null when it is not a price. The database has the same limit. */
export function readWorth(dollars: number | null | undefined): number | null {
  if (dollars == null || !Number.isFinite(dollars)) return null;
  const cents = Math.round(dollars) * 100;
  return cents >= 0 && cents <= 10_000_000 ? cents : null;
}
