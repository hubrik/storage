import { getHomePlan } from '@storage/api';
import { formatCents } from '@storage/core';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireSignedIn } from '@/lib/auth';
import { connectHref, whereItGoes } from '@/lib/ai/words';
import { AnswerForm } from './answer-form';

const box = 'mt-6 rounded-xl border border-line bg-white p-5';

/** An AI asks to work with someone's account. Supabase Auth sends them here, signed in or not. */
export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { authorization_id: id } = await searchParams;
  if (typeof id !== 'string') redirect('/account/ai');
  const { supabase, profile, customer } = await requireSignedIn(connectHref(id));
  if (!customer)
    return (
      <Message title="This is for customers">
        You are signed in as {profile.email}, which is a team account. Sign out, then connect your
        AI again.
      </Message>
    );

  const plan = await getHomePlan(supabase, profile.id);
  if (!plan.unlimited)
    return (
      <Message title="Connect your AI">
        Using your own AI is part of the Unlimited plan, for {formatCents(plan.price_cents)} a
        month. Once you have the plan, connect your AI again.
        <span className="mt-4 block">
          <Link href="/places/plan" className="font-semibold underline">
            See the Unlimited plan
          </Link>
        </span>
      </Message>
    );

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error)
    return (
      <Message title="Connect your AI">
        This took too long, or was used already. Go back to your AI and connect it again.
      </Message>
    );
  // They said yes to this one before.
  if (!('authorization_id' in data)) redirect(data.redirect_url);

  const name = data.client.name.trim() || 'An AI';
  return (
    <>
      <h1 className="font-display text-3xl font-bold [overflow-wrap:anywhere]">
        Let {name} work with your account?
      </h1>
      <div className={`${box} flex flex-col gap-4 [overflow-wrap:anywhere]`}>
        <p>
          It can do what you can do as {profile.email}: see and change your things and places, sell,
          book pickups and deliveries, and see your bills and your team. That includes what others
          share with you.
        </p>
        <p>
          We ask it to check with you before anything that costs money or cannot be undone. Your
          card, your bank account and deleting your account stay with you, here.
        </p>
        <p>
          What it reads goes to the company that makes it, maybe outside Canada, and that company
          can keep a copy after you disconnect. It calls itself {name}, and you go back to{' '}
          <strong>{whereItGoes(data.redirect_uri)}</strong>. Only say yes if you just asked for this
          there.
        </p>
        <AnswerForm id={id} name={name} />
      </div>
      <p className="mt-4 text-sm text-muted">
        You can disconnect it any time under{' '}
        <Link href="/account/ai" className="underline">
          Connect your AI
        </Link>
        .
      </p>
    </>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <h1 className="font-display text-3xl font-bold">{title}</h1>
      <div className={box}>{children}</div>
    </>
  );
}
