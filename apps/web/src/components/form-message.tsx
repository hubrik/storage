export type ActionResult = { ok: boolean; message?: string } | null;

export function FormMessage({ state }: { state: ActionResult }) {
  if (!state?.message) return null;
  return (
    <p
      role={state.ok ? 'status' : 'alert'}
      className={state.ok ? 'text-sm text-green' : 'text-sm text-danger'}
    >
      {state.message}
    </p>
  );
}
