'use client';
import type { LegalDocument } from '@storage/api';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { publishLegal } from './actions';

export function PublishForm({ doc }: { doc: LegalDocument }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(publishLegal, null);
  return (
    <details>
      <summary className="min-h-10 cursor-pointer font-semibold">Publish a new version</summary>
      <form action={action} className="mt-3 flex flex-col gap-3">
        <input type="hidden" name="kind" value={doc.kind} />
        <input type="hidden" name="title" value={doc.title} />
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Full text
          <textarea
            name="body"
            rows={20}
            defaultValue={doc.body}
            className="rounded-lg border border-line-strong bg-white p-3 text-sm font-normal"
          />
          <span className="font-normal text-muted">
            Start a heading with ## and a point with a dash. Leave an empty line between paragraphs.
            Put ** on both sides of bold words, and write a link as [words](https://address).
          </span>
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="checked" className="size-5" />A lawyer has checked this text
        </label>
        {doc.kind === 'agreement' && (
          <p className="text-sm">
            Every customer is asked to accept the new version the next time they book a pickup, a
            drop-off or a delivery.
          </p>
        )}
        {doc.kind === 'app_terms' && (
          <p className="text-sm">
            People accept the new version the next time they buy the plan. Those who have the plan
            now keep the version they accepted, until they agree to this one. Nobody is emailed
            about it by itself.
          </p>
        )}
        <FormMessage state={state} />
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 self-start rounded-xl bg-ink px-4 font-semibold text-white disabled:opacity-60"
        >
          {pending ? 'Publishing…' : 'Publish'}
        </button>
      </form>
    </details>
  );
}
