/** The storage agreement, for someone who has not accepted the one in force. */
export function AgreementTick({
  agreed,
  onChange,
}: {
  agreed: boolean;
  onChange: (agreed: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        checked={agreed}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0"
      />
      <span>
        I have read the{' '}
        <a href="/terms" target="_blank" className="font-semibold underline">
          storage agreement
        </a>{' '}
        and I accept it
      </span>
    </label>
  );
}
