'use server';
import { getHomePlan } from '@storage/api';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { connectHref } from '@/lib/ai/words';

const answerSchema = z.object({ id: z.string().min(1).max(200), answer: z.enum(['yes', 'no']) });

/** The customer lets the AI in, or not. Either way they go back to where they came from. */
export async function answerAi(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const given = answerSchema.safeParse(Object.fromEntries(form));
  if (!given.success) return { ok: false, message: 'Go back to your AI and connect it again.' };
  const { id, answer } = given.data;
  const { supabase, profile } = await requireCustomer(connectHref(id));
  if (answer === 'yes' && !(await getHomePlan(supabase, profile.id)).unlimited)
    return { ok: false, message: 'Using your own AI is part of the Unlimited plan.' };
  const options = { skipBrowserRedirect: true };
  const { data, error } =
    answer === 'yes'
      ? await supabase.auth.oauth.approveAuthorization(id, options)
      : await supabase.auth.oauth.denyAuthorization(id, options);
  if (error)
    return { ok: false, message: 'This took too long. Go back to your AI and connect it again.' };
  redirect(data.redirect_url);
}
