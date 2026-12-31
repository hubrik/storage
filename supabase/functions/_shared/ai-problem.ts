// What to tell a person when Claude gave no answer: whether trying again can help, and what to do instead.
import Anthropic from 'npm:@anthropic-ai/sdk@1.23.0';
import { errorResponse } from './http.ts';
import { reportError } from './sentry.ts';

/**
 * `paused`: our own account is refused, such as at its monthly spending limit. It stays that way until
 * someone changes something or the month ends. `busy`: it passes by itself. `other`: anything else,
 * such as an answer that cannot be read.
 */
export function aiProblem(e: unknown): 'paused' | 'busy' | 'other' {
  if (!(e instanceof Anthropic.APIError)) return 'other';
  if (e instanceof Anthropic.APIConnectionError) return 'busy';
  const status = Number(e.status);
  if ([401, 402, 403].includes(status)) return 'paused';
  // A spending limit we set comes as a 400, and the one of our usage tier as a 429. Only the words
  // tell them from a bad question and from too many at once (platform.claude.com/docs/en/api/errors).
  if ([400, 429].includes(status) && /usage limits|credit balance/i.test(e.message))
    return 'paused';
  return status === 429 || status >= 500 ? 'busy' : 'other';
}

/** Answers the person, and reports what one of us has to look at. `instead`: "Type the name yourself." */
export async function aiFailed(
  fn: string,
  e: unknown,
  say: { instead: string; other: string },
): Promise<Response> {
  const problem = aiProblem(e);
  if (!(problem === 'busy' && e instanceof Anthropic.RateLimitError)) await reportError(fn, e);
  if (problem === 'paused')
    return errorResponse(
      `AI help is paused for now. Nothing is wrong with your photo. ${say.instead}`,
      503,
    );
  if (problem === 'busy')
    return errorResponse(`The AI is busy right now. ${say.instead} Or try again in a minute.`, 503);
  return errorResponse(say.other, 502);
}
