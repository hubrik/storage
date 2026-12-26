import type { CustomerGroup } from '@storage/core';

/** Colours per customer-facing group, from globals.css, so they follow dark mode. */
export const statusColors: Record<CustomerGroup, { fg: string; bg: string }> = {
  stored: { fg: 'var(--color-stored)', bg: 'var(--color-stored-tint)' },
  for_sale: { fg: 'var(--color-sale)', bg: 'var(--color-sale-tint)' },
  coming_home: { fg: 'var(--color-green)', bg: 'var(--color-green-tint)' },
  sold: { fg: 'var(--color-sold)', bg: 'var(--color-sold-tint)' },
  other: { fg: 'var(--color-muted)', bg: 'var(--color-sold-tint)' },
};
