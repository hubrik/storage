import type { Metadata } from 'next';
import { ThemeScript } from '@/components/theme-script';
import { env } from '@/lib/env';
import { THEME_SCRIPT } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(env.NEXT_PUBLIC_SITE_URL),
  title: { default: 'STOR.IST', template: '%s · STOR.IST' },
  description:
    'Local storage and resale. We keep your things safe and sell what you no longer need.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // The script sets data-theme before React starts, which React would otherwise warn about.
    <html lang="en-CA" suppressHydrationWarning>
      <head>
        <ThemeScript code={THEME_SCRIPT} />
      </head>
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
