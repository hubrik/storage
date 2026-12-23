import { z } from 'zod';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

// ---------------------------------------------------------------------------------------------
// In the shop
// ---------------------------------------------------------------------------------------------
export const shopQuestionSchema = z.object({
  id: z.string(),
  question: z.string(),
  answer: z.string(),
  answered_at: z.string(),
});
export type ShopQuestion = z.infer<typeof shopQuestionSchema>;

/** The answered questions about a thing in the shop, oldest first. */
export async function listShopQuestions(
  db: StorageClient,
  itemId: string,
): Promise<ShopQuestion[]> {
  const { data, error } = await db
    .from('storefront_questions')
    .select('id, question, answer, answered_at')
    .eq('item_id', itemId)
    .order('answered_at')
    .limit(50);
  if (error) fail(error);
  return z.array(shopQuestionSchema).parse(data);
}

export const askSchema = z.object({
  /** Made once per question, so that sending twice asks once. */
  id: z.uuid(),
  itemId: z.uuid(),
  question: z.string().trim().min(3, 'Write your question first').max(500, 'Keep it under 500'),
  email: z.union([
    z.literal(''),
    z.string().trim().pipe(z.email('That email does not look right').max(254)),
  ]),
});

/** Called from the buyer's own browser, so the limit on asking counts them and not our server. */
export async function askQuestion(db: StorageClient, input: z.input<typeof askSchema>) {
  const q = askSchema.parse(input);
  await invoke(db, 'ask-question', {
    id: q.id,
    item_id: q.itemId,
    question: q.question,
    email: q.email,
  });
}

// ---------------------------------------------------------------------------------------------
// Back office
// ---------------------------------------------------------------------------------------------
export const questionRowSchema = z.object({
  id: z.string(),
  question: z.string(),
  asker_email: z.string().nullable(),
  answer: z.string().nullable(),
  created_at: z.string(),
  answered_at: z.string().nullable(),
  item: z.object({
    id: z.string(),
    title: z.string().nullable(),
    description: z.string().nullable(),
    status: z.string(),
    listed_at: z.string().nullable(),
  }),
});
export type QuestionRow = z.infer<typeof questionRowSchema>;

/** Questions nobody removed: the ones to answer first come first. */
export async function listQuestions(db: StorageClient): Promise<QuestionRow[]> {
  const { data, error } = await db
    .from('item_questions')
    .select(
      'id, question, asker_email, answer, created_at, answered_at, item:items!inner(id, title, description, status, listed_at)',
    )
    .is('hidden_at', null)
    .order('answered_at', { ascending: false, nullsFirst: true })
    .order('created_at')
    .limit(200);
  if (error) fail(error);
  return z.array(questionRowSchema).parse(data);
}

export async function answerQuestion(
  db: StorageClient,
  id: string,
  input: { question: string; answer: string },
) {
  const { error } = await db.rpc('answer_question', {
    p_id: id,
    p_question: input.question,
    p_answer: input.answer,
  });
  if (error) fail(error);
}

export async function hideQuestion(db: StorageClient, id: string) {
  const { error } = await db.rpc('hide_question', { p_id: id });
  if (error) fail(error);
}
