import { withSentryConfig } from '@sentry/nextjs/config';
import type { NextConfig } from 'next';

// A hosted site that is still on test cards stays out of search results.
const testSite = process.env.NEXT_PUBLIC_TEST_SITE === 'yes';

const nextConfig: NextConfig = {
  async headers() {
    // Another site must not show the page where someone lets an AI in, and catch their click.
    const connect = {
      source: '/connect',
      headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }],
    };
    if (!testSite) return [connect];
    return [
      connect,
      { source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ];
  },
  // Pages taken down in December 2026. Not permanent, so that a browser does not remember it.
  async redirects() {
    return ['/founder-letter', '/investors'].map((source) => ({
      source,
      destination: '/about',
      permanent: false,
    }));
  },
  transpilePackages: ['@storage/api', '@storage/core', '@storage/ui'],
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

// Source maps upload only when SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are set (in CI or on the host).
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
});
