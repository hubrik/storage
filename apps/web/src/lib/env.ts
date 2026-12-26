import { z } from 'zod';

const publicEnv = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  /** The public site; label QR codes point at <site>/l/<code>. */
  NEXT_PUBLIC_SITE_URL: z.string().url().default('http://localhost:3000'),
  /** 'yes' on a hosted site that still uses test cards: a notice in the shop, and no search results. */
  NEXT_PUBLIC_TEST_SITE: z.enum(['yes', 'no']).default('no'),
  /** The customer app's page in the App Store. Until it is set, "Get the app" leads to an invitation to test. */
  NEXT_PUBLIC_APP_STORE_URL: z.string().url().optional(),
  /** The same in Google Play. Until it is set, Android phones are told that the app is for iPhone. */
  NEXT_PUBLIC_PLAY_STORE_URL: z.string().url().optional(),
});

export const env = publicEnv.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || undefined,
  NEXT_PUBLIC_TEST_SITE: process.env.NEXT_PUBLIC_TEST_SITE || undefined,
  NEXT_PUBLIC_APP_STORE_URL: process.env.NEXT_PUBLIC_APP_STORE_URL || undefined,
  NEXT_PUBLIC_PLAY_STORE_URL: process.env.NEXT_PUBLIC_PLAY_STORE_URL || undefined,
});
