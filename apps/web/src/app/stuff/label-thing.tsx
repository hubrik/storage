'use client';
// A label of its own on a thing at home: scanned with the camera, or typed.
import Link from 'next/link';
import { startTransition, useState, useTransition } from 'react';
import { control, plain, primary } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { LabelScanner } from '@/components/label-scanner';
import { labelThing } from './actions';

export function LabelThing({
  id,
  name,
  hasLabel,
}: {
  id: string;
  name: string;
  hasLabel: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState('');
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<ActionResult>(null);

  function putOn(given: string) {
    setScanning(false);
    setCode(given);
    setMessage(null);
    start(async () => {
      const result = await labelThing(id, given);
      // In a transition of its own, so that it shows together with the changed page, not before it.
      startTransition(() => {
        setMessage(result);
        if (!result?.ok) return;
        setCode('');
        setOpen(false);
      });
    });
  }

  if (!open)
    return (
      <div className="flex flex-col items-start gap-3">
        <button
          type="button"
          onClick={() => {
            setMessage(null);
            setOpen(true);
          }}
          className={plain}
        >
          {hasLabel ? 'Give it another label' : 'Put a label on it'}
        </button>
        <FormMessage state={message} />
      </div>
    );
  return (
    <div
      role="group"
      aria-label={`Label for ${name}`}
      className="flex flex-col items-start gap-3 rounded-lg border border-line bg-paper p-4"
    >
      <p>
        Stick a blank label on it, then scan it or type its code.
        {hasLabel && ' The old label stops working.'}{' '}
        <Link href="/places/labels" className="underline">
          Print labels
        </Link>
      </p>
      {scanning && <LabelScanner onCode={putOn} />}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setMessage(null);
          setScanning(!scanning);
        }}
        className={scanning ? plain : primary}
      >
        {scanning ? 'Stop the camera' : 'Open the camera'}
      </button>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          putOn(code);
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-semibold">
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
            className={`${control} font-mono text-base`}
          />
        </label>
        <button type="submit" disabled={busy} className={plain}>
          {busy ? 'Saving…' : 'Use this label'}
        </button>
      </form>
      <FormMessage state={message} />
      <button
        type="button"
        onClick={() => {
          setScanning(false);
          setMessage(null);
          setOpen(false);
        }}
        className={plain}
      >
        Cancel
      </button>
    </div>
  );
}
