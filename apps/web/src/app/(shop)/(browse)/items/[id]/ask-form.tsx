'use client';
import { askQuestion, askSchema } from '@storage/api';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/client';

/** `questionId` comes with the page, so pressing Send twice asks once. */
export function AskForm({ itemId, questionId }: { itemId: string; questionId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<ActionResult>(null);

  async function send(form: HTMLFormElement) {
    const fields = new FormData(form);
    const input = askSchema.safeParse({
      id: questionId,
      itemId,
      question: fields.get('question'),
      email: fields.get('email'),
    });
    if (!input.success) {
      setState({ ok: false, message: input.error.issues[0]?.message });
      return;
    }
    setBusy(true);
    setState(null);
    try {
      await askQuestion(createClient(), input.data);
      form.reset();
      setState({
        ok: true,
        message: input.data.email
          ? 'Thanks. We will email you the answer, and it will show here too.'
          : 'Thanks. Your question shows here once we have answered it.',
      });
      // A new id for the next question.
      router.refresh();
    } catch (e) {
      setState({ ok: false, message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void send(e.currentTarget);
      }}
      className="flex max-w-xl flex-col gap-4 rounded-xl border border-line bg-white p-5"
    >
      <h3 className="font-display text-lg font-bold">Ask about it</h3>
      <label className="flex flex-col gap-1 font-semibold">
        Your question
        <textarea
          name="question"
          rows={3}
          maxLength={500}
          required
          aria-describedby="ask-help"
          className="rounded-lg border bg-white p-3 font-normal"
        />
      </label>
      <p id="ask-help" className="-mt-2 text-sm text-muted">
        We answer on this page, for everyone to read. Leave out personal details.
      </p>
      <label className="flex flex-col gap-1 font-semibold">
        Your email, if you want the answer sent to you
        <input
          name="email"
          type="email"
          autoComplete="email"
          maxLength={254}
          className="min-h-11 rounded-lg border bg-white px-3 font-normal"
        />
      </label>
      <FormMessage state={state} />
      <button
        type="submit"
        disabled={busy}
        className="min-h-12 self-start rounded-xl bg-ink px-5 font-semibold text-white disabled:opacity-60"
      >
        {busy ? 'Sending…' : 'Send question'}
      </button>
    </form>
  );
}
