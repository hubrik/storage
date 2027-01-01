'use server';
import {
  changeCustomerEmail,
  getCustomer,
  myDetailsSchema,
  removeCustomerEmail,
  setEarlyAccess,
  setHomeUnlimited,
  setHostInvited,
  setHostRenterInvited,
  setOwnPlaces,
  setUnlimitedAi,
  updateMyDetails,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireAdmin } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const customer = z.object({ customer_id: z.uuid('Reload the page and try again.') });
const withEmail = customer.extend({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
});

const refused = (error: z.ZodError): ActionResult => ({
  ok: false,
  message: error.issues[0]?.message ?? 'Check the fields.',
});

/** Runs a change, shows the customer pages afresh and says what happened. */
async function change(run: () => Promise<void>, message: string): Promise<ActionResult> {
  try {
    await run();
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/customers', 'layout');
  return { ok: true, message };
}

export async function saveDetails(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = customer.extend(myDetailsSchema.shape).safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const { customer_id, full_name, phone } = parsed.data;
  return change(async () => {
    // Not the team, and not an account that was deleted since the page was opened.
    if (!(await getCustomer(supabase, customer_id))) throw new Error('That is not a customer');
    await updateMyDetails(supabase, customer_id, { full_name, phone: phone ?? '' });
  }, 'Saved.');
}

export async function changeEmail(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = withEmail.safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const { customer_id, email } = parsed.data;
  return change(
    () => changeCustomerEmail(supabase, customer_id, email),
    `Changed. Tell them to sign in with ${email} from now on.`,
  );
}

export async function removeEmail(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = withEmail.safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const { customer_id, email } = parsed.data;
  return change(() => removeCustomerEmail(supabase, customer_id, email), 'Removed.');
}

export async function switchOwnPlaces(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = customer.extend({ on: z.enum(['yes', 'no']) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const on = parsed.data.on === 'yes';
  return change(
    () => setOwnPlaces(supabase, parsed.data.customer_id, on),
    on ? 'On. They can add to it now.' : 'Off. They can still look at what they had.',
  );
}

export async function switchUnlimitedAi(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = customer.extend({ on: z.enum(['yes', 'no']) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const on = parsed.data.on === 'yes';
  return change(
    () => setUnlimitedAi(supabase, parsed.data.customer_id, on),
    on ? 'They have no daily limit now.' : 'The daily limit is back.',
  );
}

export async function switchHomeUnlimited(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = customer.extend({ on: z.enum(['yes', 'no']) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const on = parsed.data.on === 'yes';
  return change(
    () => setHomeUnlimited(supabase, parsed.data.customer_id, on),
    on ? 'They have no limit now, for free.' : 'The free limit is back.',
  );
}

export async function switchEarlyAccess(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = customer.extend({ on: z.enum(['yes', 'no']) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const on = parsed.data.on === 'yes';
  return change(
    () => setEarlyAccess(supabase, parsed.data.customer_id, on),
    on ? 'They see all of it now.' : 'They see only what is open to everyone.',
  );
}

export async function switchHostInvited(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = customer.extend({ on: z.enum(['yes', 'no']) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const on = parsed.data.on === 'yes';
  return change(
    () => setHostInvited(supabase, parsed.data.customer_id, on),
    on ? 'They can apply now, under My places.' : 'They cannot apply any more.',
  );
}

export async function switchHostRenterInvited(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = customer.extend({ on: z.enum(['yes', 'no']) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const on = parsed.data.on === 'yes';
  return change(
    () => setHostRenterInvited(supabase, parsed.data.customer_id, on),
    on ? 'They can find a host now, under Transfer.' : 'They cannot find a host any more.',
  );
}
