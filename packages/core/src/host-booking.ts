// Storing with a host: the rules people say yes to, and how a visit is worded for both sides. Shared
// by the app, the website and the staff app. The database decides; this only says it.
import { formatCents } from './money';
import type { HostPrices } from './hosts';
import { dayName, timeIn } from './time';

/** One more each time the rules change, so that we know what someone said yes to. */
export const HOST_RULES_VERSION = 3;
/** The days of notice come from the settings. */
export const hostRules = (days: { you: number; host: number; claim: number }): string[] => [
  'Your storage contract is with the host, not with STOR.IST.',
  'Never bring food, plants or animals, fuel, gas, paint or other chemicals, weapons, drugs, cash or jewellery.',
  'Nothing worth more than $500.',
  'Everything is clean and dry, and one or two people can carry it.',
  'It all belongs to you. Your host may look at each thing with you, and may say no.',
  'You pay with your card: when you both confirm what came in, for a month and for taking it in, and then each month ahead on the same day. A month that has begun is not paid back.',
  `When something is damaged or missing, tell us in the app within ${days.claim} days after you collected it.`,
  'When a host has to stop at once, you collect your things earlier, or we collect them for you.',
  `Storage goes from month to month. You give ${days.you} days’ notice, and your host gives ${days.host}.`,
];

export const VISIT_STATUSES = [
  'asked',
  'booked',
  'open',
  'checking',
  'done',
  'declined',
  'cancelled',
  'expired',
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export type VisitKind = 'in' | 'out';

/** Still going on, or planned. */
export const isLive = (status: VisitStatus) =>
  status === 'asked' || status === 'booked' || status === 'open' || status === 'checking';

/** "2027-01-03" where the space is. */
const dayAt = (at: string, timeZone: string) =>
  new Date(at).toLocaleDateString('sv-SE', { timeZone });

/** The end of a sentence: "a.m." has its dot already. */
export const stop = (words: string) => (words.endsWith('.') ? words : `${words}.`);

/** "Saturday, January 3 at 9:30 a.m." */
export const visitWhen = (at: string, timeZone: string) =>
  `${dayName(dayAt(at, timeZone))} at ${timeIn(timeZone, at)}`;

export type VisitDay = {
  day: string;
  name: string;
  /** "Sun, Jul 4", for a row of buttons. */
  short: string;
  times: { at: string; label: string }[];
};

const shortDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** The free times by day, as nobody reads through a hundred half hours. */
export function visitDays(slots: readonly string[], timeZone: string): VisitDay[] {
  const days: VisitDay[] = [];
  for (const at of slots) {
    const day = dayAt(at, timeZone);
    let last = days.at(-1);
    if (last?.day !== day)
      days.push((last = { day, name: dayName(day), short: shortDay(day), times: [] }));
    last.times.push({ at, label: timeIn(timeZone, at) });
  }
  return days;
}

/** What it costs each month, and once to take it in. A large thing counts as one thing. */
export const hostQuote = (p: HostPrices, bins: number, large: number) => ({
  monthly: p.bin_price_cents * bins + p.large_price_cents * large,
  once: p.bin_intake_cents * bins + p.thing_intake_cents * large,
});

/** "$36 a month, and $20 once to take it in." */
export function quoteLine(p: HostPrices, bins: number, large: number): string {
  const { monthly, once } = hostQuote(p, bins, large);
  return `${formatCents(monthly)} a month${once > 0 ? `, and ${formatCents(once)} once to take it in` : ''}.`;
}

/** "2 bins and 1 large thing" */
export function bringLine(bins: number, large: number): string {
  const part = (n: number, one: string) => (n > 0 ? [`${n} ${n === 1 ? one : `${one}s`}`] : []);
  return [...part(bins, 'bin'), ...part(large, 'large thing')].join(' and ');
}

/** Every word of the search is in the part of town, the name or what the host wrote. */
export function searchHosts<T extends { host: string; area: string; intro: string }>(
  hosts: readonly T[],
  words: string,
): T[] {
  const asked = words
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  return hosts.filter((h) => {
    const text = `${h.host} ${h.area} ${h.intro}`.toLowerCase();
    return asked.every((w) => text.includes(w));
  });
}

type Visit = {
  kind: VisitKind;
  status: VisitStatus;
  starts_at: string;
  ended_by?: 'renter' | 'host' | null;
};

/** How a visit stands, for the one who stores. */
export function renterVisitWords(
  v: Visit,
  host: string,
  timeZone: string,
): { title: string; words: string } {
  const when = visitWhen(v.starts_at, timeZone);
  switch (v.status) {
    case 'asked':
      return {
        title: `Waiting for ${host}`,
        words: `${stop(`You want to come ${when}`)} We tell you when ${host} answers, within 3 days. Then you get the address.`,
      };
    case 'booked':
      return v.kind === 'in'
        ? { title: `${host} said yes`, words: stop(`Bring your things ${when}`) }
        : { title: 'You collect things', words: stop(`Come ${when}`) };
    case 'open':
      return v.kind === 'in'
        ? {
            title: `${host} is taking your things in`,
            words: 'Stay with them. You check everything here before you leave.',
          }
        : {
            title: `${host} is getting your things`,
            words: 'Look at each seal together. You check everything here before you leave.',
          };
    case 'checking':
      return v.kind === 'in'
        ? {
            title: 'Check it before you leave',
            words: `Is everything here, with the right photos and seal numbers? From your yes, ${host} looks after it, and we charge your card.`,
          }
        : {
            title: 'Check it before you leave',
            words: `Do you have everything on this list back? From your yes, it is no longer with ${host}.`,
          };
    case 'done':
      return { title: 'Done', words: 'You both confirmed it.' };
    case 'declined':
      return { title: `${host} cannot store it`, words: 'You can ask another host.' };
    case 'cancelled':
      return v.ended_by === 'renter'
        ? { title: 'You called it off', words: `The visit of ${when} is off.` }
        : { title: `${host} called it off`, words: `The visit of ${when} is off.` };
    case 'expired':
      return { title: 'It did not happen', words: `The visit of ${when} is off.` };
  }
}

/** The same for the host, in a list. */
export function hostVisitLine(v: Visit, timeZone: string): string {
  const when = visitWhen(v.starts_at, timeZone);
  if (v.status === 'asked') return `${stop(`Wants to come ${when}`)} Answer within 3 days.`;
  if (v.status === 'open') return 'They are here now.';
  if (v.status === 'checking') return 'They check it on their phone.';
  return stop(`${v.kind === 'in' ? 'Brings things' : 'Collects things'} ${when}`);
}

/** "The storage ends on June 3, 2027. Maya gave notice." */
export const noticeLine = (
  by: 'renter' | 'host',
  day: string,
  you: 'renter' | 'host',
  other: string,
) =>
  `The storage ends on ${new Date(`${day}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })}. ${by === you ? 'You' : other} gave notice.`;

/** A seal as it is printed: no spaces, in capitals. The database has the same rule. */
export function sealNumber(typed: string): string | null {
  const seal = typed.replace(/\s/g, '').toUpperCase();
  return /^[A-Z0-9-]{3,20}$/.test(seal) ? seal : null;
}
