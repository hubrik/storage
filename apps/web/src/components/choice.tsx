/** One of a group to pick from: a round button, or a tick box. */
export function Choice({
  label,
  detail,
  ...input
}: { label: string; detail: string; type: 'radio' | 'checkbox' } & Omit<
  React.ComponentProps<'input'>,
  'className' | 'type'
>) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-line-strong px-3 py-2 has-checked:border-green has-checked:bg-green-tint">
      <input {...input} className="size-5 shrink-0" />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-muted">{detail}</span>
      </span>
    </label>
  );
}
