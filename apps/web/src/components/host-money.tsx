import type { HostMoney, HostPayment } from '@storage/api';
import {
  formatCents,
  hostBillWords,
  hostEarningStatus,
  hostPaymentStatus,
  hostPeriod,
  type HostBillLine,
} from '@storage/core';

type Line = {
  id: string;
  who: string;
  from: string | null;
  to: string | null;
  lines: HostBillLine[];
  cents: number;
  status: string;
  bad: boolean;
};

function Payments({ rows }: { rows: Line[] }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((p) => (
        <li key={p.id} className="py-3">
          <p className="flex justify-between gap-4 font-semibold">
            <span>
              {p.who}
              {p.from && p.to && `, ${hostPeriod(p.from, p.to)}`}
            </span>
            <span>{formatCents(p.cents)}</span>
          </p>
          <p className={p.bad ? 'text-danger' : ''}>{p.status}</p>
          <p className="text-sm text-muted">{p.lines.map(hostBillWords).join(', ')}</p>
        </li>
      ))}
    </ul>
  );
}

/** What someone paid their hosts. */
export const HostPayments = ({ payments }: { payments: HostPayment[] }) => (
  <Payments
    rows={payments.map((p) => ({
      ...p,
      who: p.host,
      cents: p.amount_cents,
      status: hostPaymentStatus(p),
      bad: p.status === 'failed',
    }))}
  />
);

/** What a host earned, after our share. */
export const HostEarnings = ({ payments }: { payments: HostMoney['payments'] }) => (
  <Payments
    rows={payments.map((p) => ({
      ...p,
      who: p.renter,
      cents: p.host_cents,
      status: hostEarningStatus(p),
      bad: p.status === 'failed',
    }))}
  />
);
