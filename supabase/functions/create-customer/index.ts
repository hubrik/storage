// Staff add a customer at the start of an intake session.
// This is also how they find a customer who is new to their site: only by the whole email address, and
// the access log keeps it.
// Creating an auth user needs the admin API, so this runs as an edge function.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  full_name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).optional(),
});

// Enough to pick them, and nothing else about someone who may belong to another site.
const SHOWN = 'id, role, full_name, email';

serve('create-customer', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const admin = adminClient();
  const caller = await getCaller(req, admin);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role === 'staff' && caller.siteIds.length === 0)
    return errorResponse('Ask an admin which site you work at', 403);
  if (caller.role !== 'staff' && caller.role !== 'admin')
    return errorResponse('Only staff can add customers', 403);

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse('Give a valid email and a name', 400);
  const { email, full_name, phone } = parsed.data;

  const found = async (profile: { id: string }) => {
    const logged = await admin.rpc('log_customer_found', {
      p_actor: caller.id,
      p_customer: profile.id,
    });
    if (logged.error) throw new Error(logged.error.message);
    return json({ profile, created: false });
  };

  // Idempotent: an existing customer with this email is returned, not duplicated.
  const existing = await admin.from('profiles').select(SHOWN).eq('email', email).maybeSingle();
  if (existing.data) {
    if (existing.data.role !== 'customer')
      return errorResponse('That email belongs to a team member', 409);
    return found(existing.data);
  }
  // It may be an extra email on someone's account.
  const extra = await admin
    .from('profile_emails')
    .select(`profile:profiles(${SHOWN})`)
    .eq('email', email)
    .maybeSingle();
  const owner = extra.data?.profile as unknown as { id: string; role: string } | undefined;
  if (owner) {
    if (owner.role !== 'customer') return errorResponse('That email belongs to a team member', 409);
    return found(owner);
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name, phone },
  });
  if (error || !data.user)
    return errorResponse(error?.message ?? 'Could not add the customer', 400);

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select(SHOWN)
    .eq('id', data.user.id)
    .single();
  if (profileError) return errorResponse(profileError.message, 500);
  return json({ profile, created: true }, 201);
});
