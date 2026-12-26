import { getAiUseTotals, previousMonth, type AiUseTotals } from '@storage/api';
import { dateIn, formatUsdMicros, OFFICE_TZ } from '@storage/core';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { monthLabel } from '@/lib/months';
import { MonthForm } from '../month-form';

export const metadata = { title: 'AI use' };

const KIND: Record<AiUseTotals['kinds'][number]['kind'], string> = {
  suggestion: 'Suggest from the photo',
  photo_of_one: 'Photo of one thing',
  photo_list: 'Photo of many things',
  price: 'Prices from names (automatic)',
  sorting: 'Sorting into categories (automatic)',
};

/** This month and the eleven before it. */
function lastYear(): string[] {
  const out = [`${dateIn(OFFICE_TZ).slice(0, 7)}-01`];
  while (out.length < 12) out.push(previousMonth(out.at(-1)!));
  return out;
}

export default async function AiUsePage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const months = lastYear();
  const { period: asked } = await searchParams;
  const period = asked && months.includes(asked) ? asked : months[0]!;
  const { kinds, owners, unpriced } = await getAiUseTotals(supabase, period);
  const uses = kinds.reduce((n, k) => n + k.uses, 0);
  const cost = kinds.reduce((n, k) => n + k.cost, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">AI use</h1>
          <p className="mt-1 text-muted">
            What the AI was used for and what it cost us, in US dollars before tax, as we are
            billed.
          </p>
        </div>
        <MonthForm action="/admin/ai-use" period={period} months={months} />
      </div>
      {uses === 0 ? (
        <p className="text-muted">Nothing in {monthLabel(period)}.</p>
      ) : (
        <>
          <p>
            <strong>{formatUsdMicros(cost)}</strong> for {uses.toLocaleString('en-CA')}{' '}
            {uses === 1 ? 'use' : 'uses'} in {monthLabel(period)}.
            {unpriced > 0 &&
              ` ${unpriced} of them ran on a model without a known price and are not in the costs.`}
          </p>
          <section className="flex flex-col gap-3" aria-labelledby="kinds">
            <h2 id="kinds" className="font-display text-xl font-bold">
              By kind
            </h2>
            <div className="overflow-x-auto rounded-xl border border-line bg-white">
              <table className="w-full text-sm">
                <caption className="sr-only">AI use by kind</caption>
                <thead className="text-left text-muted">
                  <tr>
                    <th className="p-3">What for</th>
                    <th className="p-3 text-right">Uses</th>
                    <th className="p-3 text-right">Average</th>
                    <th className="p-3 text-right">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {kinds.map((k) => (
                    <tr key={k.kind} className="border-t border-line">
                      <td className="p-3">{KIND[k.kind]}</td>
                      <td className="p-3 text-right">{k.uses.toLocaleString('en-CA')}</td>
                      <td className="p-3 text-right">{formatUsdMicros(k.cost / k.uses, 3)}</td>
                      <td className="p-3 text-right">{formatUsdMicros(k.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="flex flex-col gap-3" aria-labelledby="owners">
            <h2 id="owners" className="font-display text-xl font-bold">
              By customer
            </h2>
            <p className="text-sm text-muted">
              Asked for is what the customer or their team did. All includes our staff and what runs
              by itself.
            </p>
            <div className="overflow-x-auto rounded-xl border border-line bg-white">
              <table className="w-full text-sm">
                <caption className="sr-only">AI use by customer</caption>
                <thead className="text-left text-muted">
                  <tr>
                    <th className="p-3">Whose things</th>
                    <th className="p-3 text-right">Asked for</th>
                    <th className="p-3 text-right">Cost of those</th>
                    <th className="p-3 text-right">All</th>
                    <th className="p-3 text-right">Cost of all</th>
                  </tr>
                </thead>
                <tbody>
                  {owners.map((o) => (
                    <tr key={o.owner_id ?? 'none'} className="border-t border-line">
                      <td className="p-3">
                        {o.owner_id ? (
                          <Link href={`/admin/customers/${o.owner_id}`} className="underline">
                            {o.name ?? 'Deleted account'}
                          </Link>
                        ) : (
                          'Several customers, or not known yet'
                        )}
                      </td>
                      <td className="p-3 text-right">{o.asked.toLocaleString('en-CA')}</td>
                      <td className="p-3 text-right">{formatUsdMicros(o.asked_cost)}</td>
                      <td className="p-3 text-right">{o.uses.toLocaleString('en-CA')}</td>
                      <td className="p-3 text-right">{formatUsdMicros(o.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
