import { getHomePlan, moneyDay } from '@storage/api';
import { formatCents } from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ActionForm, plain } from '@/components/action-form';
import { CopyButton } from '@/components/copy-button';
import { requireSignedIn } from '@/lib/auth';
import { MCP_URL } from '@/lib/ai/access';
import { disconnectAi } from './actions';

export const metadata: Metadata = { title: 'Connect your AI' };

const box = 'mt-6 rounded-xl border border-line bg-white p-5';
const heading = 'font-display text-xl font-bold';

/** How a customer lets their own AI work with their things, and which ones they let in. */
export default async function AiPage() {
  const { supabase, profile, customer } = await requireSignedIn('/account/ai');
  if (!customer) redirect('/account');
  const [plan, grants] = await Promise.all([
    getHomePlan(supabase, profile.id),
    supabase.auth.oauth.listGrants(),
  ]);
  const connected = grants.data ?? [];
  return (
    <>
      <h1 className="font-display text-3xl font-bold">Connect your AI</h1>
      <p className="mt-2 text-muted">
        Let Claude, ChatGPT or another AI work with your things. Ask it what is in the garage, to
        book a pickup, or to put your skis up for sale. It can do what you can do here, and asks you
        first when something costs money or cannot be undone.
      </p>
      {plan.unlimited ? (
        <>
          <section aria-labelledby="address" className={box}>
            <h2 id="address" className={heading}>
              Your AI needs this address
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <code className="rounded-lg bg-paper px-3 py-2 [overflow-wrap:anywhere]">
                {MCP_URL.href}
              </code>
              <CopyButton text={MCP_URL.href} what="the address" />
            </div>
          </section>
          <section aria-labelledby="claude" className={box}>
            <h2 id="claude" className={heading}>
              In Claude
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5">
              <li>
                Open{' '}
                <a href="https://claude.ai/customize/connectors" className="underline">
                  Connectors
                </a>{' '}
                on a computer.
              </li>
              <li>Choose Add, then Add custom connector.</li>
              <li>Paste the address, and choose Continue and Add.</li>
              <li>Choose Connect. You come back here to say yes.</li>
            </ol>
          </section>
          <section aria-labelledby="chatgpt" className={box}>
            <h2 id="chatgpt" className={heading}>
              In ChatGPT
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5">
              <li>
                Open{' '}
                <a href="https://chatgpt.com/plugins" className="underline">
                  Plugins
                </a>{' '}
                on a computer. Not every ChatGPT plan has this.
              </li>
              <li>Choose the plus, then Add custom MCP server.</li>
              <li>Call it STOR.IST, and paste the address under Server URL. Choose OAuth.</li>
              <li>Create and install it. You come back here to say yes.</li>
            </ol>
          </section>
          <p className="mt-6 text-sm text-muted">
            Another AI works too if it can connect to a remote MCP server. Give it the address.
          </p>
        </>
      ) : (
        <section aria-labelledby="plan" className={`${box} flex flex-col gap-3`}>
          <h2 id="plan" className={heading}>
            Part of the Unlimited plan
          </h2>
          <p>
            For {formatCents(plan.price_cents)} a month you can connect your AI, and list as many
            areas and things at home as you like. Cancel any time.
          </p>
          <Link href="/places/plan" className="font-semibold underline">
            See the Unlimited plan
          </Link>
        </section>
      )}
      <section aria-labelledby="connected" className="mt-8">
        <h2 id="connected" className={heading}>
          Connected
        </h2>
        {grants.error ? (
          <p className="mt-2 text-muted">We cannot show this now. Try again in a minute.</p>
        ) : connected.length === 0 ? (
          <p className="mt-2 text-muted">No AI is connected.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {connected.map((g) => (
              <li
                key={g.client.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-4"
              >
                <span className="[overflow-wrap:anywhere]">
                  <span className="font-semibold">{g.client.name || 'An AI'}</span>
                  <span className="block text-sm text-muted">Since {moneyDay(g.granted_at)}</span>
                </span>
                <ActionForm action={disconnectAi} submit="Disconnect" buttonClass={plain}>
                  <input type="hidden" name="id" value={g.client.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
