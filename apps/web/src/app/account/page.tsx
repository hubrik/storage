import { listExtraEmails } from '@storage/api';
import Link from 'next/link';
import { ActionForm, Field } from '@/components/action-form';
import { AiSetting } from '@/components/ai-help';
import { requireSignedIn } from '@/lib/auth';
import { saveMyDetails } from './actions';
import { AccountEmails } from './emails';

/** A person's own name, phone and emails. The team has a name and a phone here too. */
export default async function AccountPage() {
  const { supabase, profile, customer } = await requireSignedIn('/account');
  const extras = customer ? await listExtraEmails(supabase, profile.id) : [];
  return (
    <>
      <h1 className="font-display text-3xl font-bold">Account details</h1>
      <section
        aria-label="Name and phone"
        className="mt-6 rounded-xl border border-line bg-white p-4"
      >
        <ActionForm action={saveMyDetails} submit="Save name and phone">
          <Field
            label="Name"
            name="full_name"
            defaultValue={profile.full_name ?? ''}
            autoComplete="name"
            maxLength={120}
            required
          />
          <Field
            label={customer ? 'Phone (the driver may call you)' : 'Phone'}
            name="phone"
            type="tel"
            defaultValue={profile.phone ?? ''}
            autoComplete="tel"
            maxLength={30}
          />
        </ActionForm>
      </section>
      {customer ? (
        <>
          <AccountEmails main={profile.email ?? ''} extras={extras} />
          <AiSetting
            on={{
              suggest: profile.ai_allowed === true,
              auto: profile.ai_auto === true,
              team: profile.ai_team === true,
            }}
          />
          <p className="mt-8 text-sm">
            <Link
              href="/delete-account"
              className="inline-flex min-h-11 items-center text-muted underline"
            >
              Delete your account
            </Link>
          </p>
        </>
      ) : (
        <p className="mt-6 text-muted">You sign in with {profile.email}.</p>
      )}
    </>
  );
}
