// Every question to Claude goes through here, so that each answer is written down with what it cost.
import type Anthropic from 'npm:@anthropic-ai/sdk@1.23.0';
import { betaZodOutputFormat } from 'npm:@anthropic-ai/sdk@1.23.0/helpers/beta/zod';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { z } from 'npm:zod@4';
import { reportError } from './sentry.ts';

export type AiUse = {
  kind: 'suggestion' | 'photo_list' | 'photo_of_one' | 'price' | 'sorting';
  /** Null when a scheduled job asks. */
  askedBy: string | null;
  /** Whose things it is about. Null when they belong to several people, or that is not known. */
  ownerId: string | null;
};

const MODEL = 'claude-opus-5-6';

/**
 * US dollars for a million tokens, in and out, which is also millionths of a dollar for one token
 * (platform.claude.com/docs/en/about-claude/pricing, December 2026). The other models are here
 * because one of them answers when the safety checks decline.
 */
const PRICES: Record<string, { input: number; output: number }> = {
  'claude-opus-5-6': { input: 4, output: 20 },
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-opus-5': { input: 5, output: 25 },
  'claude-opus-4-8': { input: 5, output: 25 },
  'claude-opus-4-7': { input: 5, output: 25 },
  'claude-opus-4-6': { input: 5, output: 25 },
};

type Answer = Pick<Anthropic.Beta.BetaMessage, 'model' | 'usage'>;

/** In millionths of a US dollar. Null when we do not know a price, rather than a wrong amount. */
function costOf({ model, usage }: Answer): number | null {
  // A declined question has a line for each model that tried. Without those, the totals are it.
  const tries = usage.iterations?.length ? usage.iterations : [usage];
  let cost = 0;
  for (const t of tries) {
    const price = PRICES[('model' in t && t.model) || model];
    // Cached tokens have prices of their own, and nothing here uses the cache.
    if (!price || t.cache_creation_input_tokens || t.cache_read_input_tokens) return null;
    // Declining before a word is written is normally free.
    if (tries.length > 1 && t.output_tokens === 0) continue;
    cost += t.input_tokens * price.input + t.output_tokens * price.output;
  }
  return Math.round(cost);
}

/** A person never goes without their answer because it could not be written down. */
async function record(db: SupabaseClient, use: AiUse, answer: Answer) {
  try {
    const cost = costOf(answer);
    const { error } = await db.from('ai_uses').insert({
      kind: use.kind,
      asked_by: use.askedBy,
      owner_id: use.ownerId,
      model: answer.model,
      input_tokens: answer.usage.input_tokens,
      output_tokens: answer.usage.output_tokens,
      cost_usd_micros: cost,
    });
    if (error) throw new Error(error.message);
    if (cost === null) throw new Error(`No price known for ${answer.model}`);
  } catch (e) {
    await reportError('ai-use', e);
  }
}

/**
 * Asks Claude for an answer in the shape of `schema`. Null when it declined or stopped early; throws
 * when the answer cannot be read. It is written down either way, because we pay for those too.
 */
export async function askClaude<T extends z.ZodType>(
  db: SupabaseClient,
  client: Anthropic,
  use: AiUse,
  schema: T,
  question: Pick<
    Anthropic.Beta.MessageCreateParamsNonStreaming,
    'max_tokens' | 'system' | 'messages'
  > & {
    effort: 'low' | 'medium';
  },
): Promise<z.infer<T> | null> {
  const { effort, ...rest } = question;
  const format = betaZodOutputFormat(schema);
  const answer = await client.beta.messages.parse({
    ...rest,
    model: MODEL,
    // If the safety checks decline something harmless, another model answers in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: {
      effort,
      // Read after it is written down: an unreadable answer throws, and would leave no trace.
      format: { ...format, parse: (text: string) => () => format.parse(text) },
    },
  });
  await record(db, use, answer);
  const read = answer.parsed_output?.() ?? null;
  return answer.stop_reason === 'end_turn' ? read : null;
}
