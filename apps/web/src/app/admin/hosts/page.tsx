import { getHostTrust, listHostPaymentTrouble, listHosts, type ListedHost } from '@storage/api';
import { HOST_NEED, HOST_STATE_SHORT, OFFICE_TZ } from '@storage/core';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { HostPaymentList } from './payments';
import { HostTrustList } from './trust';

export const metadata = { title: 'Hosts' };

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: OFFICE_TZ,
  });

export default async function HostsPage() {
  const { supabase } = await requireAdmin();
  const [all, payments, trust] = await Promise.all([
    listHosts(supabase),
    listHostPaymentTrouble(supabase),
    getHostTrust(supabase),
  ]);
  const waiting = all.filter((h) => h.state === 'waiting');
  const refused = all.filter((h) => h.state === 'refused');
  const hosts = all.filter((h) => h.state !== 'waiting' && h.state !== 'refused');
  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <div>
        <h1 className="font-display text-3xl font-bold">Hosts</h1>
        <p className="text-muted">
          Customers who offer space at home to store other people’s things. Invite someone on their
          page under Customers, or open it to everyone in Settings.
        </p>
      </div>
      <HostTrustList db={supabase} trust={trust} link />
      {payments.length > 0 && (
        <section aria-labelledby="payments">
          <h2 id="payments" className="font-display text-xl font-bold">
            Payments to look at
          </h2>
          <div className="mt-3 rounded-xl border border-line bg-white px-4 py-1">
            <HostPaymentList payments={payments} showHost />
          </div>
        </section>
      )}
      <List title="To decide" hosts={waiting} none="Nobody is waiting." />
      <List title="Hosts" hosts={hosts} none="No hosts yet." />
      {refused.length > 0 && <List title="Refused" hosts={refused} none="" />}
    </div>
  );
}

function List({ title, hosts, none }: { title: string; hosts: ListedHost[]; none: string }) {
  const id = title.toLowerCase().replace(' ', '-');
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="font-display text-xl font-bold">
        {title}
      </h2>
      {hosts.length === 0 && <p className="mt-2">{none}</p>}
      <ul className="mt-3 flex flex-col gap-3">
        {hosts.map((h) => (
          <li key={h.id} className="rounded-xl border border-line bg-white p-4">
            <Link href={`/admin/hosts/${h.id}`} className="font-semibold underline">
              {h.host_name ?? h.host_email ?? 'Customer'}
            </Link>
            <p className="text-sm text-muted">
              {h.place_name} · {h.address}
            </p>
            <p className="text-sm">
              {h.state === 'waiting'
                ? h.second_look_at
                  ? `Asked for a second look on ${day(h.second_look_at)}`
                  : `Applied on ${day(h.created_at)}`
                : HOST_STATE_SHORT[h.state]}
              {h.state !== 'refused' &&
                (h.missing.length > 0
                  ? ` · still needed: ${h.missing.map((m) => HOST_NEED[m].name.toLowerCase()).join(', ')}`
                  : h.state === 'waiting' && ' · everything is checked')}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
