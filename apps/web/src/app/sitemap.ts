import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { listStorefront } from '@storage/api';
import { env } from '@/lib/env';
import { publicClient } from '@/lib/supabase/public';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const items = await listStorefront(publicClient());
  return [
    { url: `${env.NEXT_PUBLIC_SITE_URL}/`, changeFrequency: 'daily', priority: 1 },
    { url: `${env.NEXT_PUBLIC_SITE_URL}/terms`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${env.NEXT_PUBLIC_SITE_URL}/privacy`, changeFrequency: 'yearly', priority: 0.3 },
    ...items.map((i) => ({
      url: `${env.NEXT_PUBLIC_SITE_URL}/items/${i.id}`,
      lastModified: i.updated_at,
      changeFrequency: 'daily' as const,
      priority: 0.8,
    })),
  ];
}
