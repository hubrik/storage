import { z } from 'zod';
import { formatCents } from './money';

/** The roles someone on the team can have, with what each can do. */
export const TEAM_ROLES = ['staff', 'driver', 'admin'] as const;
export const teamRoleSchema = z.enum(TEAM_ROLES);
export type TeamRole = z.infer<typeof teamRoleSchema>;

export const TEAM_ROLE_HELP: Record<TeamRole, string> = {
  staff: 'Works at the unit and in the back office',
  driver: 'Sees only their own pickups',
  admin: 'Everything, including money, settings and the team',
};

/** "7 h 30 min" */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Add days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const day = (date: string, withMonth: boolean) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-CA', {
    ...(withMonth ? { month: 'short' } : {}),
    day: 'numeric',
    timeZone: 'UTC',
  });

/** "Dec 16, 2026" for a YYYY-MM-DD date. */
export function formatDay(date: string): string {
  return `${day(date, true)}, ${date.slice(0, 4)}`;
}

/** "$22.50 an hour and $5 a pickup": only the parts of a rate that pay something. */
export function payRateLabel(rate: {
  hourly_cents: number;
  per_pickup_cents: number;
  per_period_cents: number;
}): string {
  const parts = [
    rate.hourly_cents > 0 && `${formatCents(rate.hourly_cents)} an hour`,
    rate.per_pickup_cents > 0 && `${formatCents(rate.per_pickup_cents)} a pickup`,
    rate.per_period_cents > 0 && `${formatCents(rate.per_period_cents)} each pay period`,
  ].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'no pay';
}

/** "Dec 16 to 31, 2026" for a pay period, which is always inside one month. */
export function payPeriodLabel(start: string, end: string): string {
  return `${day(start, true)} to ${day(end, false)}, ${start.slice(0, 4)}`;
}

/** Minutes worked in a shift, without its break. An open one runs to `now`. */
export function shiftMinutes(
  shift: { started_at: string; ended_at: string | null; break_minutes: number },
  now: Date = new Date(),
): number {
  const end = shift.ended_at ? new Date(shift.ended_at) : now;
  const total = Math.floor((end.getTime() - new Date(shift.started_at).getTime()) / 60_000);
  return Math.max(total - shift.break_minutes, 0);
}
