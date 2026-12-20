// Error reports for edge functions. Only active when the SENTRY_DSN secret is set.
// The Deno SDK has no per-request scopes for Deno.serve, so default integrations are off and
// every capture runs in its own scope (Supabase's guide: functions/examples/sentry-monitoring).
import { errorResponse } from './http.ts';

type SentryModule = typeof import('npm:@sentry/deno@11.28.0');
let sentry: Promise<SentryModule | null> | null = null;

function load(): Promise<SentryModule | null> {
  const dsn = Deno.env.get('SENTRY_DSN');
  if (!dsn) return Promise.resolve(null);
  sentry ??= import('npm:@sentry/deno@11.28.0').then((S) => {
    S.init({
      dsn,
      defaultIntegrations: false,
      environment: Deno.env.get('SENTRY_ENVIRONMENT') ?? 'production',
      sendDefaultPii: false,
    });
    return S;
  });
  return sentry;
}

export async function reportError(fn: string, error: unknown, extra?: Record<string, unknown>) {
  console.error(fn, error);
  try {
    const S = await load();
    if (!S) return;
    S.withScope((scope) => {
      scope.setTag('function', fn);
      scope.setTag('region', Deno.env.get('SB_REGION') ?? 'local');
      scope.setTag('execution_id', Deno.env.get('SB_EXECUTION_ID') ?? '');
      if (extra) scope.setContext('details', extra);
      S.captureException(error);
    });
    await S.flush(2000);
  } catch (e) {
    console.error('sentry', e);
  }
}

/** Deno.serve with unhandled errors reported and answered with a plain 500. */
export function serve(fn: string, handler: (req: Request) => Response | Promise<Response>) {
  Deno.serve(async (req) => {
    try {
      return await handler(req);
    } catch (error) {
      await reportError(fn, error, { method: req.method });
      return errorResponse('Something went wrong. Try again in a moment.', 500);
    }
  });
}
