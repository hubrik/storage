'use client';
import {
  describeProof,
  INVENTORY_NOTE,
  INVENTORY_PLACES,
  inventoryCsv,
  inventoryFileName,
  inventoryPdf,
  inventoryFiles,
  inventoryReady,
  inventoryScope,
  pickRows,
  rowValues,
  WHOLE_INVENTORY,
  type InsuranceRow,
  type StuffChoice,
} from '@storage/api';
import { useState } from 'react';
import { plain, primary } from '@/components/button-styles';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { ValueLines } from '@/components/value-lines';
import { createClient } from '@/lib/supabase/client';

function save(part: BlobPart, type: string, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([part], { type }));
  link.download = name;
  link.click();
  // Not at once: some browsers still have to read it.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function Inventory({
  rows,
  owners,
  name,
}: {
  rows: InsuranceRow[];
  /** Whose things there are, when they are not all of one. */
  owners: StuffChoice[];
  name: string | null;
}) {
  const [choice, setChoice] = useState(WHOLE_INVENTORY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<ActionResult>(null);
  const picked = pickRows(rows, choice);
  const choose = (part: Partial<typeof choice>) => {
    setChoice({ ...choice, ...part });
    setMessage(null);
  };

  async function pdf() {
    setBusy(true);
    setMessage(null);
    try {
      const { bytes, missing } = await inventoryPdf(picked, {
        name,
        scope: inventoryScope(choice, owners),
        owners,
        ...(await inventoryFiles(createClient(), picked)),
      });
      save(new Uint8Array(bytes), 'application/pdf', `${inventoryFileName()}.pdf`);
      setMessage({ ok: true, message: inventoryReady(missing) });
    } catch {
      setMessage({ ok: false, message: 'Could not make the PDF. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  function spreadsheet() {
    save(inventoryCsv(picked, owners), 'text/csv;charset=utf-8', `${inventoryFileName()}.csv`);
    setMessage({ ok: true, message: inventoryReady(0) });
  }

  return (
    <div className="mt-6 flex flex-col gap-5">
      <Pills
        label="Where the things are"
        choices={INVENTORY_PLACES}
        on={choice.where}
        disabled={busy}
        onPick={(where) => choose({ where })}
      />
      {owners.length > 0 && (
        <Pills
          label="Whose things"
          choices={[{ key: null, label: 'Everyone’s' }, ...owners]}
          on={choice.owner}
          disabled={busy}
          onPick={(owner) => choose({ owner })}
        />
      )}
      <section aria-labelledby="list" className="rounded-xl border border-line bg-white p-5">
        <h2 id="list" className="font-display text-xl font-bold">
          {picked.length} {picked.length === 1 ? 'thing' : 'things'}
        </h2>
        {picked.length > 0 ? (
          <>
            <ValueLines values={rowValues(picked)} />
            <p className="mt-4 text-sm text-muted">{describeProof(picked)}</p>
          </>
        ) : (
          <p className="mt-2 text-muted">Nothing fits that.</p>
        )}
      </section>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy || picked.length === 0}
          onClick={() => void pdf()}
          className={primary}
        >
          {busy ? 'Making the PDF…' : 'Download PDF with photos and receipts'}
        </button>
        <button
          type="button"
          disabled={busy || picked.length === 0}
          onClick={spreadsheet}
          className={plain}
        >
          Download spreadsheet
        </button>
      </div>
      <FormMessage state={message} />
      <p className="text-sm text-muted">{INVENTORY_NOTE}</p>
    </div>
  );
}

function Pills<K extends string | null>({
  label,
  choices,
  on,
  disabled,
  onPick,
}: {
  label: string;
  choices: { key: K; label: string }[];
  on: K;
  disabled: boolean;
  onPick: (key: K) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {choices.map((c) => (
        <button
          key={c.key ?? ''}
          type="button"
          aria-pressed={on === c.key}
          disabled={disabled}
          onClick={() => onPick(c.key)}
          className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${on === c.key ? 'border-ink bg-ink text-white' : 'border-field bg-white'}`}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
