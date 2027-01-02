import { describeValues, type Values } from '@storage/api';

/** The replacement cost and the resale value of things, added up. */
export const ValueLines = ({ values }: { values: Values }) => (
  <dl className="mt-2 divide-y divide-line">
    {describeValues(values).map((v) => (
      <div key={v.key} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3">
        <dt className="font-semibold">{v.label}</dt>
        <dd className="font-display text-2xl font-bold">{v.total}</dd>
        <dd className="w-full text-sm text-muted">{v.detail}</dd>
      </div>
    ))}
  </dl>
);
