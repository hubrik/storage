import { dateIn, formatDay, OFFICE_TZ } from '@storage/core';
import Link from 'next/link';
import { loadCustomer } from './customer';
import { CustomerTabs } from './tabs';

export default async function CustomerLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: React.ReactNode;
}) {
  const { customer, role } = await loadCustomer((await params).id);
  return (
    <>
      <Link href="/admin/customers" className="text-sm underline">
        All customers
      </Link>
      <h1 className="mt-2 font-display text-3xl font-bold">
        {customer.full_name ?? 'No name yet'}
      </h1>
      <p className="text-muted">
        Customer since {formatDay(dateIn(OFFICE_TZ, new Date(customer.created_at)))}
        {role === 'admin' && (
          <>
            {' · '}
            <Link href={`/admin/access-log?person=${customer.id}`} className="underline">
              Who opened this
            </Link>
          </>
        )}
      </p>
      <CustomerTabs id={customer.id} things={customer.things} />
      <div className="mt-6">{children}</div>
    </>
  );
}
