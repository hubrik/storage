import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export const feedbackInputSchema = z.object({
  id: z.string().uuid(),
  message: z.string().trim().min(1, 'Write a few words first').max(2000),
  screen: z.string().max(100).optional(),
  appVersion: z.string().max(40).optional(),
});

export async function sendFeedback(db: StorageClient, input: z.input<typeof feedbackInputSchema>) {
  const f = feedbackInputSchema.parse(input);
  const { error } = await db.rpc('send_feedback', {
    p_id: f.id,
    p_message: f.message,
    p_screen: f.screen ?? '',
    p_app_version: f.appVersion ?? '',
  });
  if (error) fail(error);
}

export async function finishOnboarding(db: StorageClient) {
  const { error } = await db.rpc('finish_onboarding');
  if (error) fail(error);
}

export const feedbackRowSchema = z.object({
  id: z.string(),
  message: z.string(),
  screen: z.string().nullable(),
  app_version: z.string().nullable(),
  created_at: z.string(),
  handled_at: z.string().nullable(),
  customer: z.object({ full_name: z.string().nullable(), email: z.string().nullable() }).nullable(),
});
export type FeedbackRow = z.infer<typeof feedbackRowSchema>;

export async function listFeedback(db: StorageClient, limit = 100): Promise<FeedbackRow[]> {
  const { data, error } = await db
    .from('feedback')
    .select(
      'id, message, screen, app_version, created_at, handled_at, customer:profiles!feedback_customer_id_fkey(full_name, email)',
    )
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error);
  return z.array(feedbackRowSchema).parse(data);
}

export async function handleFeedback(db: StorageClient, id: string) {
  const { error } = await db.rpc('handle_feedback', { p_id: id });
  if (error) fail(error);
}
