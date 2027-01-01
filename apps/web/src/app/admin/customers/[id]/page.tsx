import {
  getCustomerHomePlan,
  hasEarlyAccess,
  hasUnlimitedAi,
  isHostInvited,
  isHostRenterInvited,
  listCustomerTeam,
  listExtraEmails,
  listPlanPayments,
  mayChangeOwnPlaces,
  moneyDay,
  paymentDay,
  type PlanPayment,
} from '@storage/api';
import { formatPrice } from '@storage/core';
import {
  DetailsForm,
  EmailForm,
  EarlyAccessForm,
  HomeUnlimitedForm,
  HostInvitedForm,
  HostRenterInvitedForm,
  OwnPlacesForm,
  RemoveEmailForm,
  UnlimitedAiForm,
} from '../forms';
import { loadCustomer } from './customer';

export const metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, role, customer } = await loadCustomer((await params).id);
  const [
    extras,
    team,
    ownPlaces,
    unlimitedAi,
    plan,
    planPayments,
    hostInvited,
    renterInvited,
    early,
  ] = await Promise.all([
    listExtraEmails(supabase, customer.id),
    listCustomerTeam(supabase, customer.id),
    mayChangeOwnPlaces(supabase, customer.id),
    hasUnlimitedAi(supabase, customer.id),
    getCustomerHomePlan(supabase, customer.id),
    listPlanPayments(supabase, customer.id),
    isHostInvited(supabase, customer.id),
    isHostRenterInvited(supabase, customer.id),
    hasEarlyAccess(supabase, customer.id),
  ]);
  const canEdit = role === 'admin';

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <Section id="details" title="Details">
        {canEdit ? (
          <DetailsForm customer={customer} />
        ) : (
          <>
            <p>Phone: {customer.phone ?? 'none'}</p>
            <p className="text-sm text-muted">Only admins can change a customer’s details.</p>
          </>
        )}
      </Section>

      <Section id="emails" title="Emails">
        {canEdit ? (
          <EmailForm customerId={customer.id} email={customer.email} />
        ) : (
          <p>Main email: {customer.email}</p>
        )}
        {extras.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <h3 className="font-semibold">Also get copies of bills and notices</h3>
            <ul className="flex flex-col gap-3">
              {extras.map((email) => (
                <li key={email}>
                  {canEdit ? <RemoveEmailForm customerId={customer.id} email={email} /> : email}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section id="team" title="Team">
        <p className="text-sm text-muted">
          People this customer lets see or manage their things. The customer chooses them in the
          app.
        </p>
        {team.length === 0 ? (
          <p>Nobody else.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {team.map((m) => (
              <li key={m.id}>
                <p className="font-semibold">{m.name ?? m.email}</p>
                <p className="text-sm text-muted">
                  {m.name ? `${m.email} · ` : ''}
                  {m.role === 'manage' ? 'Can manage' : 'Can look at'}{' '}
                  {!m.spaces
                    ? 'everything'
                    : m.spaces.length > 0
                      ? `what the team shares, and ${m.spaces.join(', ')}`
                      : 'what the team shares'}
                  {m.joined ? '' : ' · invited, has not said yes'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="own-places" title="Their own places">
        <p className="text-sm text-muted">
          Their list of what is in their own garage, basement or anywhere else. It is private:
          nobody on our team can see it. Switched off, they can look but not change it.
        </p>
        <p>{ownPlaces ? 'On.' : 'Off.'}</p>
        {canEdit && <OwnPlacesForm customerId={customer.id} on={ownPlaces} />}
        <p className="border-t border-line pt-4">Plan: {planLine(plan)}</p>
        {planPayments.length > 0 && (
          <div>
            <h3 className="font-semibold">Payments for the plan</h3>
            <ul>
              {planPayments.map((p) => (
                <li key={p.id}>{paymentLine(p)}</li>
              ))}
            </ul>
          </div>
        )}
        {canEdit && <HomeUnlimitedForm customerId={customer.id} on={plan.free} />}
      </Section>

      <Section id="early-access" title="Early access">
        <p className="text-sm text-muted">
          Sees storage, selling, bills and hosting, also while those are not open to everyone. What
          is open is in Settings.
        </p>
        <p>{early ? 'On.' : 'Off.'}</p>
        {canEdit && <EarlyAccessForm customerId={customer.id} on={early} />}
      </Section>

      <Section id="hosting" title="Hosting">
        <p className="text-sm text-muted">
          Storing other people’s things at home. While that is not open to everyone, only people you
          invite can apply.
        </p>
        <p>{hostInvited ? 'Invited: they can apply.' : 'Not invited.'}</p>
        {canEdit && <HostInvitedForm customerId={customer.id} on={hostInvited} />}
        <p>
          {renterInvited
            ? 'Invited: they can find a host and store there.'
            : 'They cannot find a host yet, unless it is open to everyone.'}
        </p>
        {canEdit && <HostRenterInvitedForm customerId={customer.id} on={renterInvited} />}
      </Section>

      <Section id="ai-limit" title="AI help">
        <p className="text-sm text-muted">
          How often they can ask for suggestions and lists from photos. Each one costs us a few
          cents. The daily limit for everyone is in Settings.
        </p>
        <p>{unlimitedAi ? 'No limit.' : 'The usual daily limit.'}</p>
        {canEdit && <UnlimitedAiForm customerId={customer.id} on={unlimitedAi} />}
      </Section>
    </div>
  );
}

const PAID: Record<string, string> = {
  trialing: 'pays',
  active: 'pays',
  past_due: 'payment failed, being tried again,',
};

const DISPUTE = {
  open: ', disputed: answer it in Stripe',
  won: ', dispute won',
  lost: ', dispute lost',
};

const paymentLine = (p: PlanPayment) =>
  `${paymentDay(p.paid_at)}: ${formatPrice(p.amount_cents, p.currency)}` +
  (p.refunded_cents ? `, ${formatPrice(p.refunded_cents, p.currency)} refunded` : '') +
  (p.dispute ? DISPUTE[p.dispute] : '');

/** In words, with what they pay next to what we gave them. */
function planLine({ free, paid }: Awaited<ReturnType<typeof getCustomerHomePlan>>): string {
  const words = paid && PAID[paid.status];
  const paying =
    words &&
    `${words} ${formatPrice(paid.price_cents, paid.currency)} a month${paid.source === 'apple' ? ' through Apple' : ''}${paid.sandbox ? ' (a test, no real money)' : ''}, ${paid.cancels ? 'ends' : 'renews'} ${moneyDay(paid.period_end)}`;
  if (free) return paying ? `Unlimited for free, but still ${paying}.` : 'Unlimited, for free.';
  return paying ? `Unlimited, ${paying}.` : 'Free.';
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
