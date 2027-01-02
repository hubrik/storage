import { z } from 'zod';

/** When something was bought, as precise as its owner knows: 2021, 2021-06 or 2021-06-14. */
export const boughtSchema = z.string().regex(/^\d{4}(-\d\d(-\d\d)?)?$/);

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const two = (n: number) => String(n).padStart(2, '0');

/** "sept" is 9. Undefined when it is not a month. */
function monthOf(word: string): number | undefined {
  const at = word.length < 3 ? -1 : MONTHS.findIndex((m) => m.toLowerCase().startsWith(word));
  return at >= 0 ? at + 1 : undefined;
}

/**
 * What someone typed, such as "2021", "June 2021", "June 14, 2021" or "2021-06-14". Null when it is none
 * of those, is no real day or is still to come. "06/07/2021" is none: it is one day here and another there.
 */
export function readBought(text: string, now = new Date()): string | null {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/(\d)(st|nd|rd|th)\b/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = ((): [string, (number | undefined)?, string?] | null => {
    let m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(t);
    if (m?.[1]) return [m[1], m[2] === undefined ? undefined : Number(m[2]), m[3]];
    m = /^([a-z]+)(?: (\d{1,2}))? (\d{4})$/.exec(t);
    if (m?.[1] && m[3]) return [m[3], monthOf(m[1]) ?? 0, m[2]];
    m = /^(\d{1,2}) ([a-z]+) (\d{4})$/.exec(t);
    if (m?.[2] && m[3]) return [m[3], monthOf(m[2]) ?? 0, m[1]];
    return null;
  })();
  if (!parts) return null;
  const [year, month, dayText] = parts;
  const day = dayText === undefined ? undefined : Number(dayText);
  if (Number(year) < 1900) return null;
  if (month !== undefined && (month < 1 || month > 12)) return null;
  if (month !== undefined && day !== undefined) {
    const last = new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
    if (day < 1 || day > last) return null;
  }
  const bought = [year, month && two(month), day && two(day)].filter(Boolean).join('-');
  const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return bought > today.slice(0, bought.length) ? null : bought;
}

/** "2021", "June 2021" or "June 14, 2021". `readBought` reads it back. */
export function boughtText(bought: string): string {
  const [year = '', month, day] = bought.split('-');
  const name = month && MONTHS[Number(month) - 1];
  if (!name) return year;
  return day ? `${name} ${Number(day)}, ${year}` : `${name} ${year}`;
}

export const BOUGHT_EXAMPLE = 'Such as 2021 or June 14, 2021';
/** When `readBought` gives nothing. */
export const BOUGHT_PROBLEM = 'Type a year, or a date such as June 14, 2021.';
