// An admin adds someone to the team. They can sign in with an emailed code right away.
// Creating a sign-in needs the admin API, so this runs as an edge function; a database trigger on the
// role (20261229010000_staff_accounts.sql) makes their staff record in the same step.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  full_name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(['staff', 'driver', 'admin']),
  site_id: z.uuid().nullish(),
});

const FAILED = 'Could not add this person. Try again in a minute.';

serve('add-staff', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'admin') return errorResponse('Only admins can add staff', 403);

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse('Give a valid email, a name and a role', 400);
  const { email, full_name, phone, role, site_id } = parsed.data;

  if (!site_id && role !== 'admin') return errorResponse('Pick the site they work at', 400);
  if (site_id) {
    const site = await db
      .from('locations')
      .select('id')
      .eq('id', site_id)
      .eq('kind', 'site')
      .maybeSingle();
    if (!site.data) return errorResponse('Pick a site', 400);
  }

  const existing = await db
    .from('profiles')
    .select('id, role, staff:staff_members(ended_on)')
    .eq('email', email)
    .maybeSingle();
  if (existing.error) {
    console.error('add-staff', existing.error);
    return errorResponse(FAILED, 500);
  }
  if (existing.data && existing.data.role !== 'customer')
    return errorResponse('That person is on the team already', 409);
  // Someone who was on the team before can come back. A customer keeps their own account.
  if (existing.data && !existing.data.staff)
    return errorResponse('That email belongs to a customer. Use another email for work.', 409);
  const extra = await db.from('profile_emails').select('email').eq('email', email).maybeSingle();
  if (extra.data)
    return errorResponse('That email is an extra email on another account. Use another one.', 409);

  let id = existing.data?.id as string | undefined;
  const isNew = !id;
  if (!id) {
    const made = await db.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { full_name, phone },
    });
    if (made.error || !made.data.user) {
      console.error('add-staff', made.error);
      return errorResponse(FAILED, 500);
    }
    id = made.data.user.id;
  }

  const joined = await db
    .from('profiles')
    .update({ role, full_name, ...(phone ? { phone } : {}) })
    .eq('id', id);
  if (joined.error) {
    console.error('add-staff', joined.error);
    // Do not leave a customer account nobody asked for.
    if (isNew) await db.auth.admin.deleteUser(id);
    // 22023: written for people, such as "This person is a customer with things or bills here".
    return joined.error.code === '22023'
      ? errorResponse(joined.error.message, 409)
      : errorResponse(FAILED, 500);
  }

  // They are on the team now. What follows can be set or said again, so it does not undo that.
  // Their usual site becomes one of the sites they can see, by a trigger.
  const placed = await db
    .from('staff_members')
    .update({ site_id: site_id ?? null })
    .eq('profile_id', id);
  if (placed.error) console.error('add-staff: site not set', placed.error);
  const mailed = await db.from('emails').insert({
    to_email: email,
    to_name: full_name,
    subject: 'You are on the STOR.IST team',
    body:
      `Hi ${full_name},\n\nYou can now sign in to the STOR.IST Staff app with this email address. ` +
      'We email you a 6-digit code each time, so there is no password.\n\n' +
      'In the app, open My account to check your details, clock in and see your pay.',
  });
  if (mailed.error) console.error('add-staff: no welcome email', mailed.error);
  return json({ id, emailed: !mailed.error }, 201);
});
