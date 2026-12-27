/**
 * The clock bills and back office records are on, wherever the sites are: one bill covers a
 * customer's things at every site. Anything that happens at a site uses that site's time zone.
 */
export const OFFICE_TZ = 'America/Vancouver';

/** The time zones a site can be in. */
export const CANADIAN_TIME_ZONES = [
  { id: 'America/Vancouver', name: 'Pacific (Vancouver)' },
  { id: 'America/Whitehorse', name: 'Yukon (Whitehorse)' },
  { id: 'America/Edmonton', name: 'Mountain (Edmonton)' },
  { id: 'America/Regina', name: 'Saskatchewan (Regina)' },
  { id: 'America/Winnipeg', name: 'Central (Winnipeg)' },
  { id: 'America/Toronto', name: 'Eastern (Toronto)' },
  { id: 'America/Halifax', name: 'Atlantic (Halifax)' },
  { id: 'America/St_Johns', name: 'Newfoundland (St. John’s)' },
] as const;

/** The date at a moment in a time zone, as YYYY-MM-DD. */
export function dateIn(timeZone: string, at: Date = new Date()): string {
  return at.toLocaleDateString('en-CA', { timeZone });
}

/** Minutes a time zone's clock is ahead of UTC at a given moment (negative in Canada). */
function offsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** "2026-12-22" and "10:30" on the clock in a time zone, as an ISO instant. Handles daylight saving. */
export function wallTimeToIso(timeZone: string, date: string, time: string): string {
  const guess = new Date(`${date}T${time}:00Z`);
  const first = new Date(guess.getTime() - offsetMinutes(timeZone, guess) * 60_000);
  // Re-check at the found instant, in case the guess fell on the other side of a clock change.
  return new Date(guess.getTime() - offsetMinutes(timeZone, first) * 60_000).toISOString();
}

/** "10:00 a.m." in a time zone. */
export function timeIn(timeZone: string, iso: string): string {
  return new Date(iso).toLocaleTimeString('en-CA', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  });
}

/** "Sat, Dec 22, 10:00 a.m.–12:00 p.m." in a time zone. */
export function windowLabel(
  window: { starts_at: string; ends_at: string },
  timeZone: string,
): string {
  const day = new Date(window.starts_at).toLocaleDateString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone,
  });
  return `${day}, ${timeIn(timeZone, window.starts_at)}–${timeIn(timeZone, window.ends_at)}`;
}

/** "Friday, January 8", for a date without a time. */
export const dayName = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-CA', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
