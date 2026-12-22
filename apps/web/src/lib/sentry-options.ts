// Shared Sentry settings. Without a DSN (local development, tests) nothing is sent.
export const sentryOptions = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
  enabled: !!process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.1,
  // Customers' names, emails and addresses stay out of error reports.
  sendDefaultPii: false,
};
