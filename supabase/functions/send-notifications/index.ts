// Sends queued notifications to people's phones through Expo's push service.
// Run every minute by a scheduled job (see docs/decisions.md); only callers holding the
// service key may run it. Safe to run twice at once: each batch is claimed before sending.
import { adminClient, serviceKeys } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json, requireEnv } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';

const EXPO_PUSH_URL = Deno.env.get('EXPO_PUSH_URL') ?? 'https://exp.host/--/api/v2/push/send';
const BATCH = 100;

type Notification = {
  id: string;
  user_id: string;
  title: string;
  body: string;
  item_id: string | null;
  kind: string;
};
type Ticket = { status: 'ok' | 'error'; details?: { error?: string } };

/** The caller holds the service key: the raw key, or the service-role token the gateway swaps it for. */
async function isServiceCaller(
  req: Request,
  admin: ReturnType<typeof adminClient>,
): Promise<boolean> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token) return false;
  if (serviceKeys().includes(token)) return true;
  if (token.startsWith('sb_')) return false;
  const { data, error } = await admin.auth.getClaims(token);
  return !error && data?.claims?.role === 'service_role';
}

serve('send-notifications', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  requireEnv('SUPABASE_URL');
  const admin = adminClient();
  if (!(await isServiceCaller(req, admin))) return errorResponse('Not allowed', 403);

  // Claim a batch: stamp sent_at first so a parallel run skips these rows.
  const { data: claimed, error } = await admin.rpc('claim_notifications', { p_limit: BATCH });
  if (error) return errorResponse(error.message, 500);
  const batch = (claimed ?? []) as Notification[];
  if (batch.length === 0) return json({ sent: 0 });

  const userIds = [...new Set(batch.map((n) => n.user_id))];
  const { data: tokens } = await admin
    .from('push_tokens')
    .select('token, user_id')
    .in('user_id', userIds);
  const byUser = new Map<string, string[]>();
  for (const t of tokens ?? []) byUser.set(t.user_id, [...(byUser.get(t.user_id) ?? []), t.token]);

  const messages: {
    to: string;
    title: string;
    body: string;
    data: Record<string, unknown>;
    sound: 'default';
    _id: string;
  }[] = [];
  for (const n of batch) {
    for (const to of byUser.get(n.user_id) ?? []) {
      messages.push({
        to,
        title: n.title,
        body: n.body,
        sound: 'default',
        data: { kind: n.kind, itemId: n.item_id },
        _id: n.id,
      });
    }
  }

  const failed = new Map<string, string>();
  const deadTokens: string[] = [];
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(chunk.map(({ _id, ...m }) => m)),
      });
      const body = (await res.json().catch(() => ({}))) as { data?: Ticket[] };
      chunk.forEach((m, j) => {
        const ticket = body.data?.[j];
        if (!res.ok || !ticket) failed.set(m._id, `Push service answered ${res.status}`);
        else if (ticket.status === 'error') {
          if (ticket.details?.error === 'DeviceNotRegistered') deadTokens.push(m.to);
          else failed.set(m._id, ticket.details?.error ?? 'Push failed');
        }
      });
    } catch (e) {
      for (const m of chunk) failed.set(m._id, e instanceof Error ? e.message : 'Push failed');
    }
  }

  if (deadTokens.length) await admin.from('push_tokens').delete().in('token', deadTokens);
  for (const n of batch) {
    const devices = (byUser.get(n.user_id) ?? []).length;
    await admin
      .from('notifications')
      .update({ devices, error: failed.get(n.id) ?? null })
      .eq('id', n.id);
  }
  return json({ sent: batch.length, messages: messages.length, failed: failed.size });
});
