import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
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

export default nextConfig;
