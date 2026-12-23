// Staff add a customer at the start of an intake session.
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

serve('create-customer', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const admin = adminClient();
  const caller = await getCaller(req, admin);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'staff' && caller.role !== 'admin')
    return errorResponse('Only staff can add customers', 403);

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse('Give a valid email and a name', 400);
  const { email, full_name, phone } = parsed.data;

  // Idempotent: an existing customer with this email is returned, not duplicated.
  const existing = await admin.from('profiles').select('*').eq('email', email).maybeSingle();
  if (existing.data) {
    if (existing.data.role !== 'customer')
      return errorResponse('That email belongs to a team member', 409);
    return json({ profile: existing.data, created: false });
  }
  // It may be an extra email on someone's account.
  const extra = await admin
    .from('profile_emails')
    .select('profile:profiles(*)')
    .eq('email', email)
    .maybeSingle();
  const owner = extra.data?.profile as unknown as { role: string } | undefined;
  if (owner) {
    if (owner.role !== 'customer') return errorResponse('That email belongs to a team member', 409);
    return json({ profile: owner, created: false });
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
    .select('*')
    .eq('id', data.user.id)
    .single();
  if (profileError) return errorResponse(profileError.message, 500);
  return json({ profile, created: true }, 201);
});
