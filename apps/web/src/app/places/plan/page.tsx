import {
  getBusiness,
  getHomePlan,
  getLegalDocument,
  mayChangeOwnPlaces,
  moneyDay,
} from '@storage/api';
import {
  APPLE_SUBSCRIPTIONS_URL,
  formatCents,
  formatPrice,
  planOrder,
  usedLine,
  type HomePlan,
} from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CardButton } from '@/components/card-button';
import { LegalBody } from '@/components/legal-body';
import { RefreshSoon } from '@/components/refresh-soon';
import { requireSignedIn } from '@/lib/auth';
import { publicClient } from '@/lib/supabase/public';
import { CancelPlanForm, KeepPlanForm, StartPlanButton } from '../plan-buttons';

export const metadata: Metadata = { title: 'Your plan' };

const box = 'rounded-xl border border-line bg-white p-5';
const title = 'font-display text-xl font-bold';

/** What they have at home, what is free and the monthly plan. Stripe sends people back here. */
export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/places/plan');
  if (!customer) return null;
  const [{ plan: came }, plan, on] = await Promise.all([
    searchParams,
    getHomePlan(supabase, profile.id),
    mayChangeOwnPlaces(supabase, profile.id),
  ]);
  const waiting = came === 'started' && !plan.unlimited;
  return (
    <div className="max-w-2xl">
      <nav aria-label="Where this is" className="text-sm">
        <Link href="/places" className="underline">
          My places
        </Link>
      </nav>
      <h1 className="mt-2 font-display text-3xl font-bold">Your plan</h1>
      <p className="mt-2 text-muted">
        For what you keep at home. What you store with us is on your bill, and does not count here.
      </p>
      <div className="mt-6 flex flex-col gap-6">
        {waiting ? (
          <p role="status" className={box}>
            <RefreshSoon />
            Waiting for Stripe to confirm your payment. Your plan shows here by itself.
          </p>
        ) : plan.unlimited ? (
          <Unlimited plan={plan} started={came === 'started'} canAdd={on} />
        ) : (
          <Free plan={plan}>
            <Order price={formatCents(plan.price_cents)} />
          </Free>
        )}
      </div>
    </div>
  );
}

/** What they buy and on what terms, to check before they pay. */
async function Order({ price }: { price: string }) {
  const db = publicClient();
  const [seller, terms] = await Promise.all([getBusiness(db), getLegalDocument(db, 'app_terms')]);
  return (
    <StartPlanButton
      price={price}
      order={planOrder({ seller, price, through: 'card' })}
      terms={terms.version}
    >
      <LegalBody body={terms.body} />
    </StartPlanButton>
  );
}

function Free({ plan, children }: { plan: HomePlan; children: React.ReactNode }) {
  const price = formatCents(plan.price_cents);
  return (
    <>
      <section aria-labelledby="free" className={box}>
        <h2 id="free" className={title}>
          Free
        </h2>
        <p className="mt-2">
          You use {usedLine(plan)}. When that is full, you can still move, change and remove
          everything.
        </p>
      </section>
      <section aria-labelledby="unlimited" className={`${box} flex flex-col gap-3`}>
        <h2 id="unlimited" className={title}>
          Unlimited, {price} a month
        </h2>
        <p>
          As many areas and things as you like. {price} is charged every month until you cancel, and
          you can cancel any time. For now it is only for people who live in British Columbia.
        </p>
        {children}
      </section>
    </>
  );
}

function Unlimited({
  plan,
  started,
  canAdd,
}: {
  plan: HomePlan;
  started: boolean;
  /** Not when an admin switched their places off. */
  canAdd: boolean;
}) {
  const until = plan.paid_until && moneyDay(plan.paid_until);
  return (
    <section aria-labelledby="unlimited" className={`${box} flex flex-col gap-3`}>
      <h2 id="unlimited" className={title}>
        Unlimited
      </h2>
      {started && (
        <p role="status" className="text-green">
          Thank you. Add as many areas and things as you like.
        </p>
      )}
      <p>You have {usedLine(plan)}.</p>
      {canAdd && (
        <Link
          href="/places#add"
          className="flex min-h-11 items-center self-start rounded-xl bg-ink px-4 font-semibold text-white"
        >
          Add a place
        </Link>
      )}
      {!plan.status ? (
        <p>It is free for you.</p>
      ) : plan.source === 'apple' ? (
        <PaidToApple plan={plan} until={until} />
      ) : plan.status === 'past_due' ? (
        <>
          <p className="text-danger">
            Your card payment of {formatCents(plan.price_cents)} did not go through. We will try
            again in a few days, or right away with another card.
          </p>
          <CardButton from="places/plan" change />
          <CancelPlanForm ends="It stops today, and the open payment is dropped." />
        </>
      ) : plan.cancels ? (
        <>
          <p>It ends on {until}, and nothing more is charged.</p>
          <KeepPlanForm />
        </>
      ) : (
        <>
          <p>
            {formatCents(plan.price_cents)} a month. The next payment is on {until}.
          </p>
          <CancelPlanForm ends={`You keep it until ${until}.`} />
        </>
      )}
    </section>
  );
}

/** Bought in the iPhone app: only Apple can change or stop it. */
function PaidToApple({ plan, until }: { plan: HomePlan; until: string | null }) {
  return (
    <>
      {plan.status === 'past_due' ? (
        <p className="text-danger">
          Apple could not take your last payment, and will try again. Check how you pay Apple.
        </p>
      ) : plan.cancels ? (
        <p>It ends on {until}, and nothing more is charged.</p>
      ) : (
        <p>
          {formatPrice(plan.price_cents, plan.currency)} a month. The next payment is on {until}.
        </p>
      )}
      <p>
        You pay through Apple. Change or cancel it in{' '}
        <a href={APPLE_SUBSCRIPTIONS_URL} className="font-semibold underline">
          your Apple subscriptions
        </a>
        , or on your iPhone under Settings, your name, Subscriptions.
      </p>
    </>
  );
}
