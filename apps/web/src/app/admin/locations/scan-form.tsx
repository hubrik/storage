'use client';
import { useRef, useState, useTransition } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { LabelScanner } from '@/components/label-scanner';
import { checkScan, confirmScan, type ScanOffer } from './scan-actions';

const button =
  'min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-white disabled:opacity-60';
const plain =
  'min-h-11 rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold disabled:opacity-60';

/**
 * Scan or type a label at a place. A blank label is put on the place; the label of a thing or a
 * bin moves it here. Either way it says what it read and asks first.
 */
export function ScanForm({
  id,
  kind,
  name,
  hasLabel,
  prominent = false,
}: {
  id: string;
  kind: 'bin' | 'shelf' | 'spot';
  name: string;
  hasLabel: boolean;
  /** A button on the place's own page. In the long list, a link. */
  prominent?: boolean;
}) {
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState('');
  const [offer, setOffer] = useState<ScanOffer>();
  const [result, setResult] = useState<ActionResult>(null);
  const [pending, startTransition] = useTransition();
  const details = useRef<HTMLDetailsElement>(null);

  function look(scanned: string) {
    setScanning(false);
    setCode(scanned);
    setResult(null);
    startTransition(async () => {
      const answer = await checkScan(id, scanned);
      // Closed while it was looking: nothing to ask any more.
      if (!details.current?.open) return;
      if (answer.ok) setOffer(answer.offer);
      else setResult(answer);
    });
  }

  function confirm(accepted: ScanOffer) {
    startTransition(async () => {
      const done = await confirmScan(id, accepted.code, accepted.step);
      setOffer(undefined);
      setResult(done);
      if (done.ok) setCode('');
    });
  }

  return (
    <details
      ref={details}
      className="mt-1 text-sm open:basis-full"
      onToggle={(e) => {
        if (e.currentTarget.open) return;
        setScanning(false);
        setOffer(undefined);
        setResult(null);
      }}
    >
      <summary
        aria-label={`Scan a QR code for ${name}`}
        className={
          prominent
            ? `${button} inline-flex cursor-pointer items-center`
            : `inline-block min-h-8 cursor-pointer underline ${hasLabel ? 'text-muted' : 'font-semibold'}`
        }
      >
        {hasLabel ? 'Scan a QR code' : 'Attach a label'}
      </summary>
      <div className="mt-2 flex flex-col items-start gap-3 rounded-lg border border-line bg-paper p-3">
        {offer ? (
          <>
            <p role="status" className="text-base font-semibold">
              {offer.text}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                autoFocus
                disabled={pending}
                onClick={() => confirm(offer)}
                className={button}
              >
                {offer.button}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setOffer(undefined)}
                className={plain}
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-muted">
              Scan a blank label to put it on {name}, or the label of a{' '}
              {kind === 'shelf' ? 'bin or a thing' : 'thing'} to move it here.
            </p>
            {scanning && <LabelScanner onCode={look} />}
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setResult(null);
                setScanning(!scanning);
              }}
              className={scanning ? plain : button}
            >
              {scanning ? 'Stop the camera' : 'Open the camera'}
            </button>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                look(code);
              }}
            >
              <label className="flex flex-col gap-1 font-semibold">
                Or type the code under it
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="K7MP Q2XZ"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  // 16px, or an iPhone zooms in on it.
                  className="min-h-11 rounded-lg border border-line-strong bg-white px-2 font-mono text-base"
                />
              </label>
              <button disabled={pending} className={plain}>
                {pending ? 'Checking…' : 'Check'}
              </button>
            </form>
            <FormMessage state={result} />
          </>
        )}
      </div>
    </details>
  );
}
