import {
  getActivity,
  getPayPeriod,
  getStaffMember,
  listLocations,
  listPayRates,
  listRecordedPay,
  listSecondSteps,
  listShifts,
  listTeamSites,
  rateOn,
  staffName,
  type PayPeriod,
} from '@storage/api';
import {
  addDays,
  dateIn,
  formatCents,
  formatDay,
  formatMinutes,
  OFFICE_TZ,
  payPeriodLabel,
  payRateLabel,
  ROLE_LABELS,
  shiftMinutes,
  timeIn,
  wallTimeToIso,
} from '@storage/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';
import {
  DetailsForm,
  JobForm,
  PaidForm,
  RateForm,
  RemoveForm,
  ResetStepForm,
  ShiftForm,
  UndoPaidForm,
} from '../forms';

export const metadata = { title: 'Staff' };

const dayName = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: OFFICE_TZ,
  });

export default async function StaffMemberPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ on?: string; added?: string }>;
}) {
  const { supabase, profile: me } = await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const { on, added } = await searchParams;
  const today = dateIn(OFFICE_TZ);
  const day = z.iso.date().safeParse(on);
  const from30 = addDays(today, -29);

  const member = await getStaffMember(supabase, id.data);
  if (!member) notFound();
  const pay = await getPayPeriod(supabase, id.data, day.success ? day.data : today);
  const [rates, recorded, shifts, work, locations, teamSites, secondSteps] = await Promise.all([
    listPayRates(supabase, id.data),
    listRecordedPay(supabase, id.data),
    listShifts(
      supabase,
      id.data,
      wallTimeToIso(OFFICE_TZ, pay.period_start, '00:00'),
      wallTimeToIso(OFFICE_TZ, addDays(pay.period_end, 1), '00:00'),
    ),
    getActivity(supabase, id.data, from30, today),
    listLocations(supabase),
    listTeamSites(supabase),
    listSecondSteps(supabase),
  ]);
  const name = staffName(member);
  const left = !!member.ended_on;
  const sites = locations.filter((l) => l.kind === 'site').map((s) => ({ id: s.id, name: s.name }));
  const paid = recorded.find((r) => r.period_start === pay.period_start);
  const over = pay.period_end < today || left;

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <div>
        <Link href="/admin/staff" className="text-sm underline">
          All staff
        </Link>
        <h1 className="mt-2 font-display text-3xl font-bold">{name}</h1>
        <p className="text-muted">
          {left
            ? `Left the team on ${formatDay(member.ended_on!)}`
            : ROLE_LABELS[member.profile.role]}{' '}
          · {member.profile.email}
        </p>
        {added && !left && (
          <p role="status" className="mt-3 rounded-xl bg-green-tint p-3 text-green-dark">
            {name} is on the team and can sign in now.{' '}
            {added === 'emailed'
              ? 'We are emailing them how.'
              : 'We could not email them, so tell them to sign in to the staff app with this email.'}{' '}
            Set their pay rate below.
          </p>
        )}
      </div>

      <Section id="pay" title="Hours and pay">
        <nav aria-label="Pay period" className="flex flex-wrap items-center gap-3 text-sm">
          <Link
            href={`/admin/staff/${id.data}?on=${addDays(pay.period_start, -1)}`}
            className="underline"
          >
            Earlier
          </Link>
          <strong className="text-base">{payPeriodLabel(pay.period_start, pay.period_end)}</strong>
          {pay.period_end < today && (
            <Link
              href={`/admin/staff/${id.data}?on=${addDays(pay.period_end, 1)}`}
              className="underline"
            >
              Later
            </Link>
          )}
        </nav>
        <PayLines pay={pay} />
        {pay.long_days.length > 0 && (
          <p className="text-sm text-sale">
            Over 8 hours on {pay.long_days.map((d) => dayName(`${d}T20:00:00Z`)).join(', ')}.
            Overtime is not worked out here, so check it and add it when you record the pay.
          </p>
        )}
        <p className="text-sm text-muted">
          Before tax, deductions, overtime and vacation pay. Recording pay does not send any money.
        </p>
        {paid ? (
          <div className="flex flex-wrap items-center gap-4">
            <p className="font-semibold text-green">Recorded as paid on {dayName(paid.paid_at)}.</p>
            <UndoPaidForm key={paid.id} id={paid.id} />
          </div>
        ) : over ? (
          <PaidForm
            key={pay.period_start}
            profileId={id.data}
            periodStart={pay.period_start}
            total={pay.total}
          />
        ) : (
          <p className="text-sm">
            You can record this as paid from {formatDay(addDays(pay.period_end, 1))}, when the
            period is over.
          </p>
        )}

        <h3 className="font-semibold">Shifts</h3>
        {shifts.length === 0 && <p className="text-sm text-muted">No shifts in this pay period.</p>}
        <ul className="flex flex-col divide-y divide-line">
          {shifts.map((s) => {
            const line = `${dayName(s.started_at)}, ${timeIn(OFFICE_TZ, s.started_at)} to ${
              s.ended_at ? timeIn(OFFICE_TZ, s.ended_at) : 'now'
            }${s.break_minutes ? `, ${s.break_minutes} min break` : ''} · ${formatMinutes(shiftMinutes(s))}${
              s.changed_at ? ' · set by an admin' : ''
            }`;
            return (
              <li key={s.id} className="py-1">
                {paid ? (
                  <p className="py-2 text-sm">{line}</p>
                ) : (
                  <details>
                    <summary className="min-h-11 cursor-pointer py-2 text-sm">{line}</summary>
                    <div className="py-3">
                      <ShiftForm profileId={id.data} shift={s} />
                    </div>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        {!paid && (
          <details>
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">Add a shift</summary>
            <div className="mt-2">
              <ShiftForm profileId={id.data} />
            </div>
          </details>
        )}
      </Section>

      {!left && (
        <Section id="rate" title="Pay rate">
          {rates.length > 0 && (
            <ul className="text-sm">
              {rates.map((r) => (
                <li key={r.effective_from}>
                  From {formatDay(r.effective_from)}: {payRateLabel(r)}
                </li>
              ))}
            </ul>
          )}
          {rates.length === 0 && <p className="text-sm text-sale">No pay rate yet.</p>}
          <RateForm
            profileId={id.data}
            rate={rateOn(rates, today)}
            from={rates.length ? today : member.started_on}
          />
        </Section>
      )}

      <Section id="work" title="Work in the last 30 days">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Time worked" value={formatMinutes(work.minutes)} />
          <Stat label="Pickups done" value={work.pickups} />
          <Stat label="Things put in storage" value={work.stored} />
          <Stat label="Moves" value={work.moved} />
          <Stat label="Things handed over" value={work.handed_over} />
          <Stat label="Questions answered" value={work.answered} />
        </dl>
      </Section>

      <Section id="details" title="Details">
        <DetailsForm member={member} />
        <p className="text-sm text-muted">
          They change the email they sign in with themselves, in the staff app under My account.
        </p>
      </Section>

      {!left && (
        <Section id="job" title="Job">
          <JobForm member={member} sites={sites} worksAt={teamSites.get(id.data) ?? []} />
        </Section>
      )}
      {!left && member.profile_id !== me.id && (
        <Section id="second-step" title="Second sign-in step">
          {secondSteps.has(id.data) ? (
            <>
              <p className="text-sm">
                On. After a reset they are signed out everywhere, and sign in with the emailed code
                until they set it up again. Reset it only when they ask you in person or by phone.
              </p>
              <ResetStepForm profileId={id.data} />
            </>
          ) : (
            <p className="text-sm">
              Not set up. They do it themselves, in the back office or the staff app.
            </p>
          )}
        </Section>
      )}
      {!left && member.profile_id !== me.id && (
        <Section id="leave" title="Leaving">
          <RemoveForm profileId={id.data} name={name} />
        </Section>
      )}
    </div>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="font-display text-xl font-bold">
        {title}
      </h2>
      <div className="mt-3 flex flex-col gap-4 rounded-xl border border-line bg-white p-4">
        {children}
      </div>
    </section>
  );
}

function PayLines({ pay }: { pay: PayPeriod }) {
  const lines: [string, number][] = [[formatMinutes(pay.minutes), pay.hours_amount]];
  if (pay.pickups)
    lines.push([pay.pickups === 1 ? '1 pickup' : `${pay.pickups} pickups`, pay.pickups_amount]);
  if (pay.fixed_amount) lines.push(['Fixed amount', pay.fixed_amount]);
  if (pay.adjustment) lines.push([pay.adjustment_note ?? 'Adjustment', pay.adjustment]);
  return (
    <dl className="grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1">
      {lines.map(([label, cents]) => (
        <div key={label} className="contents">
          <dt>{label}</dt>
          <dd className="text-right tabular-nums">{formatCents(cents)}</dd>
        </div>
      ))}
      <div className="contents font-bold">
        <dt>Total</dt>
        <dd className="text-right tabular-nums">{formatCents(pay.total)}</dd>
      </div>
    </dl>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-display text-xl font-bold">{value}</dd>
    </div>
  );
}
