import { getCustomer, listCustomerPickups, listExtraEmails, listInventory } from '@storage/api';
import { dateIn, formatDay, OFFICE_TZ } from '@storage/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { StatusBadge } from '@/components/status-badge';
import { requireTeam } from '@/lib/auth';
import { DetailsForm, EmailForm, RemoveEmailForm } from '../forms';

export const metadata = { title: 'Customer' };

const PICKUP_STATUS = { booked: 'Booked', collected: 'Picked up', cancelled: 'Cancelled' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, role } = await requireTeam();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const customer = await getCustomer(supabase, id.data);
  if (!customer) notFound();
  const [extras, things, pickups] = await Promise.all([
    listExtraEmails(supabase, customer.id),
    listInventory(supabase, { ownerId: customer.id }),
    listCustomerPickups(supabase, customer.id),
  ]);
  const canEdit = role === 'admin';

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <div>
        <Link href="/admin/customers" className="text-sm underline">
          All customers
        </Link>
        <h1 className="mt-2 font-display text-3xl font-bold">
          {customer.full_name ?? 'No name yet'}
        </h1>
        <p className="text-muted">
          Customer since {formatDay(dateIn(OFFICE_TZ, new Date(customer.created_at)))}
        </p>
      </div>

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

      <Section id="things" title="Things">
        {things.rows.length === 0 ? (
          <p className="text-muted">Nothing yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {things.rows.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <Link href={`/admin/inventory/${t.id}`} className="font-semibold underline">
                    {t.title ?? 'Untitled item'}
                  </Link>
                  {t.location_name && (
                    <span className="block text-sm text-muted">{t.location_name}</span>
                  )}
                </span>
                {t.status && <StatusBadge status={t.status} />}
              </li>
            ))}
          </ul>
        )}
        {things.total > things.rows.length && (
          <p className="text-sm text-muted">
            The latest {things.rows.length} of {things.total}. Search{' '}
            <Link
              href={`/admin/inventory?${new URLSearchParams({ q: customer.email ?? '' })}`}
              className="underline"
            >
              Inventory
            </Link>{' '}
            for the rest.
          </p>
        )}
      </Section>

      <Section id="pickups" title="Latest pickups">
        {pickups.length === 0 ? (
          <p className="text-muted">None yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {pickups.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <span className="font-semibold">{formatDay(p.pickup_date)}</span>
                  <span className="block text-sm text-muted">{p.address}</span>
                </span>
                <span>{PICKUP_STATUS[p.status]}</span>
              </li>
            ))}
          </ul>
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
