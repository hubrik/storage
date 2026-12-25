import { listExtraEmails } from '@storage/api';
import { DetailsForm, EmailForm, RemoveEmailForm } from '../forms';
import { loadCustomer } from './customer';

export const metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, role, customer } = await loadCustomer((await params).id);
  const extras = await listExtraEmails(supabase, customer.id);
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
