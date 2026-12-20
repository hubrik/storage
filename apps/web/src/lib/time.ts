/** The unit is in Nelson, BC. Dates and times people type mean local time there. */
export const UNIT_TZ = 'America/Vancouver';

/** Today's date at the unit, as YYYY-MM-DD. */
export function unitToday(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: UNIT_TZ });
}

/** Minutes the unit's clock is ahead of UTC at a given moment (negative in BC). */
function offsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: UNIT_TZ,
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

/** "2026-12-22" and "10:30" at the unit, as an ISO instant. Handles daylight saving. */
export function unitTimeToIso(date: string, time: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = new Date(Date.UTC(y!, m! - 1, d!, hh!, mm!));
  const first = new Date(guess.getTime() - offsetMinutes(guess) * 60_000);
  // Re-check at the found instant, in case the guess fell on the other side of a clock change.
  return new Date(guess.getTime() - offsetMinutes(first) * 60_000).toISOString();
}

/** "Sat, Dec 22, 10:00 a.m.–12:00 p.m." at the unit. */
export function windowLabel(startsAt: string, endsAt: string): string {
  const day = new Date(startsAt).toLocaleDateString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: UNIT_TZ,
  });
  const t = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-CA', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: UNIT_TZ,
    });
  return `${day}, ${t(startsAt)}–${t(endsAt)}`;
}
