import {
  getPayPeriod,
  listLocations,
  listOpenShifts,
  listSecondSteps,
  listStaff,
  listTeamSites,
  staffName,
  type StaffMember,
} from '@storage/api';
import {
  formatCents,
  formatDay,
  formatMinutes,
  OFFICE_TZ,
  payPeriodLabel,
  ROLE_LABELS,
  timeIn,
} from '@storage/core';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { AddStaffForm } from './forms';

export const metadata = { title: 'Staff' };

export default async function StaffPage() {
  const { supabase } = await requireAdmin();
  const [members, open, locations, teamSites, secondSteps] = await Promise.all([
    listStaff(supabase),
    listOpenShifts(supabase),
    listLocations(supabase),
    listTeamSites(supabase),
    listSecondSteps(supabase),
  ]);
  const team = members.filter((m) => !m.ended_on);
  const former = members.filter((m) => m.ended_on);
  const pay = await Promise.all(team.map((m) => getPayPeriod(supabase, m.profile_id)));
  const period = pay[0];
  const since = new Map(open.map((s) => [s.profile_id, s.started_at]));
  const sites = locations.filter((l) => l.kind === 'site');

  const siteNames = (m: StaffMember) =>
    m.profile.role === 'admin'
      ? 'Every site'
      : sites
          .filter((s) => teamSites.get(m.profile_id)?.includes(s.id))
          .map((s) => s.name)
          .join(', ') || 'No site yet';

  const name = (m: StaffMember) => (
    <Link href={`/admin/staff/${m.profile_id}`} className="font-semibold underline">
      {staffName(m)}
    </Link>
  );

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="font-display text-3xl font-bold">Staff</h1>
        <p className="mt-1 text-muted">
          Who works here, their hours and their pay. Pick a name to change anything.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full text-sm">
          <caption className="sr-only">The team</caption>
          <thead className="text-left text-muted">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Role</th>
              <th className="p-3">Sites</th>
              <th className="p-3">Second step</th>
              <th className="p-3">Now</th>
              <th className="p-3 text-right">Hours</th>
              <th className="p-3 text-right">Pay so far</th>
            </tr>
          </thead>
          <tbody>
            {team.map((m, i) => (
              <tr key={m.profile_id} className="border-t border-line">
                <td className="p-3">
                  {name(m)}
                  <span className="block text-muted">{m.profile.email}</span>
                </td>
                <td className="p-3">{ROLE_LABELS[m.profile.role]}</td>
                <td className="p-3">{siteNames(m)}</td>
                <td className="p-3">{secondSteps.has(m.profile_id) ? 'On' : 'Not set up'}</td>
                <td className="p-3">
                  {since.has(m.profile_id)
                    ? `Clocked in at ${timeIn(OFFICE_TZ, since.get(m.profile_id)!)}`
                    : 'Not clocked in'}
                </td>
                <td className="p-3 text-right">{formatMinutes(pay[i]!.minutes)}</td>
                <td className="p-3 text-right">{formatCents(pay[i]!.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {period && (
        <p className="-mt-5 text-sm text-muted">
          Hours and pay are for {payPeriodLabel(period.period_start, period.period_end)}, before
          tax, deductions, overtime and vacation pay.
        </p>
      )}

      <section aria-labelledby="add" className="max-w-3xl">
        <h2 id="add" className="font-display text-xl font-bold">
          Add someone
        </h2>
        <div className="mt-3 rounded-xl border border-line bg-white p-4">
          <AddStaffForm sites={sites.map((s) => ({ id: s.id, name: s.name }))} />
        </div>
      </section>

      {former.length > 0 && (
        <section aria-labelledby="former">
          <h2 id="former" className="font-display text-xl font-bold">
            No longer on the team
          </h2>
          <ul className="mt-3 flex flex-col gap-2">
            {former.map((m) => (
              <li key={m.profile_id}>
                {name(m)} <span className="text-sm text-muted">left {formatDay(m.ended_on!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
