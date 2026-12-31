export type Slot = { id: string; label: string; left: number };

/** The times someone can come to our storage, to pick one of. */
export function TimeChoices({
  legend,
  none,
  slots,
  value,
  onChange,
}: {
  /** What they are for. Read out, not shown. */
  legend: string;
  /** What to say when there are none. */
  none: string;
  slots: Slot[];
  value?: string;
  onChange: (id: string) => void;
}) {
  if (slots.length === 0) return <p className="text-muted">{none}</p>;
  return (
    <fieldset className="w-full">
      <legend className="sr-only">{legend}</legend>
      <div className="flex flex-col gap-2">
        {slots.map((s) => (
          <label
            key={s.id}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-line-strong bg-white px-3 py-1 has-checked:border-green has-checked:bg-green-tint"
          >
            <input
              type="radio"
              name="slot"
              checked={s.id === value}
              disabled={s.left <= 0}
              onChange={() => onChange(s.id)}
              className="size-5 shrink-0"
            />
            <span className="flex-1">{s.label}</span>
            <span className="text-sm text-muted">
              {s.left <= 0 ? 'Full' : `${s.left} ${s.left === 1 ? 'spot' : 'spots'} left`}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
