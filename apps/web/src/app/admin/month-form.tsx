import { monthLabel } from '@/lib/months';

/** Shows a page for another month. */
export function MonthForm({
  action,
  period,
  months,
}: {
  action: string;
  period: string;
  months: string[];
}) {
  return (
    <form className="flex items-end gap-2" action={action}>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Month
        <select
          name="period"
          defaultValue={period}
          className="min-h-10 rounded-lg border border-line-strong bg-white px-2 text-sm"
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        className="min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold"
      >
        Show
      </button>
    </form>
  );
}
