import { CUSTOMER_STATUS_LABELS, customerGroup, type ItemStatus } from '@storage/core';
import { statusColors } from '@/lib/status-colors';

/** Back-office badge: shows the internal status name and the customer-facing colour. */
export function StatusBadge({ status }: { status: ItemStatus }) {
  const c = statusColors[customerGroup(status)];
  return (
    <span
      className="inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap"
      style={{ color: c.fg, background: c.bg }}
      title={`Customer sees: ${CUSTOMER_STATUS_LABELS[status]}`}
    >
      {status.replace('_', ' ')}
    </span>
  );
}
