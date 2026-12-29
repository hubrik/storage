import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { listShopPages, searchShop } from '@storage/api';
import { shopSearchPath } from '@storage/core';
import { env } from '@/lib/env';
import { publicClient } from '@/lib/supabase/public';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const db = publicClient();
  const [items, shop] = await Promise.all([listShopPages(db), searchShop(db, {}, { pageSize: 1 })]);
  return [
    { url: `${env.NEXT_PUBLIC_SITE_URL}/`, changeFrequency: 'monthly', priority: 1 },
    { url: `${env.NEXT_PUBLIC_SITE_URL}/shop`, changeFrequency: 'daily', priority: 0.9 },
    ...[
      'how-it-works',
      'about',
      'sustainability',
      'founder-letter',
      'investors',
      'get-the-app',
      'create-account',
      'returns',
      'contact',
      'app-terms',
      'buyer-terms',
      'terms',
      'privacy',
    ].map((page) => ({
      url: `${env.NEXT_PUBLIC_SITE_URL}/${page}`,
      changeFrequency: 'yearly' as const,
      priority: 0.3,
    })),
    ...shop.categories.map((c) => ({
      url: `${env.NEXT_PUBLIC_SITE_URL}${shopSearchPath({ category: c.slug })}`,
      changeFrequency: 'daily' as const,
      priority: 0.6,
    })),
    ...items.map((i) => ({
      url: `${env.NEXT_PUBLIC_SITE_URL}/items/${i.id}`,
      lastModified: i.updated_at,
      changeFrequency: 'daily' as const,
      priority: 0.8,
    })),
  ];
}
