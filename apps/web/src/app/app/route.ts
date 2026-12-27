import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { appAddress } from '@/lib/app-address';

/** The address in the QR code: each kind of phone goes to where it can get the app. */
export function GET(request: NextRequest) {
  const to = appAddress(request.headers.get('user-agent') ?? '', {
    appStore: env.NEXT_PUBLIC_APP_STORE_URL,
    playStore: env.NEXT_PUBLIC_PLAY_STORE_URL,
  });
  return NextResponse.redirect(new URL(to, request.url), {
    // The answer differs by phone, and changes once the app is in a store.
    headers: { 'Cache-Control': 'no-store' },
  });
}
