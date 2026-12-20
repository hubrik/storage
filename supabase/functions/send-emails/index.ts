// Sends queued emails (order receipts, sale news, refunds). Run every minute by a scheduled job;
// only callers holding the service key may run it. Each batch is claimed before sending, so two
// runs never send the same email; a failed send goes back in the queue.
//
// EMAIL_API_URL picks where mail goes: locally Mailpit's send API (nothing leaves the machine);
// in production Resend's API with RESEND_API_KEY.
import { adminClient, hasServiceKey } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json, requireEnv } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';

type Email = {
  id: string;
  to_email: string;
  to_name: string | null;
  subject: string;
  body: string;
};

const FROM_EMAIL = Deno.env.get('EMAIL_FROM') ?? 'shop@storage.test';
const FROM_NAME = 'Storage.ai';

async function send(email: Email, text: string): Promise<void> {
  const url = requireEnv('EMAIL_API_URL');
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const res = resendKey
    ? await fetch(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${resendKey}`,
          'content-type': 'application/json',
          'idempotency-key': `email-${email.id}`,
        },
        body: JSON.stringify({
          from: `${FROM_NAME} <${FROM_EMAIL}>`,
          to: [email.to_email],
          subject: email.subject,
          text,
        }),
      })
    : await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          From: { Email: FROM_EMAIL, Name: FROM_NAME },
          To: [{ Email: email.to_email, Name: email.to_name ?? '' }],
          Subject: email.subject,
          Text: text,
        }),
      });
  if (!res.ok) throw new Error(`Mail service answered ${res.status}`);
}

serve('send-emails', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  if (!hasServiceKey(req)) return errorResponse('Not allowed', 403);
  const db = adminClient();
  const site = requireEnv('SITE_URL');

  const claimed = await db.rpc('claim_emails', { p_limit: 50 });
  if (claimed.error) return errorResponse(claimed.error.message, 500);
  let sent = 0;
  let failed = 0;
  for (const email of claimed.data as Email[]) {
    try {
      await send(email, email.body.replaceAll('{{site}}', site));
      sent++;
    } catch (e) {
      failed++;
      console.error('send-emails', email.id, e);
      await db.rpc('email_failed', { p_email_id: email.id, p_error: String(e) });
    }
  }
  return json({ sent, failed });
});
