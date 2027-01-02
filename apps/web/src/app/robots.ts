import type { MetadataRoute } from 'next';
import { env } from '@/lib/env';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin',
        '/places',
        '/stuff',
        '/transfer',
        '/pickups',
        '/drop-off',
        '/deliveries',
        '/retrieve',
        '/money',
        '/insurance',
        '/account',
        '/connect',
        '/mcp',
        '/orders/',
        '/l/',
        '/sign-in',
        '/app-return',
      ],
    },
    // Search engines may read a test site, because that is how they see its "noindex".
    ...(env.NEXT_PUBLIC_TEST_SITE === 'yes'
      ? {}
      : { sitemap: `${env.NEXT_PUBLIC_SITE_URL}/sitemap.xml` }),
  };
}
