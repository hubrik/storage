import { createServerClient } from '@supabase/ssr';
import type { Database } from '@storage/api';
import { NextResponse, type NextRequest } from 'next/server';
import { env } from '../env';

/** Refresh the auth session on each request and send people who are signed out away from the back office and customer pages. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet)
            response.cookies.set(name, value, options);
          for (const [key, value] of Object.entries(headers ?? {}))
            response.headers.set(key, value);
        },
      },
    },
  );

  // Do not run code between createServerClient and getClaims.
  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims?.sub;

  const forMembers =
    /^\/(admin|places|stuff|transfer|pickups|drop-off|deliveries|retrieve|money|insurance|account|connect)(\/|$)/;
  if (!signedIn && forMembers.test(request.nextUrl.pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = '/sign-in';
    // With what was behind it: an AI that asks to connect is known by that.
    url.search = '';
    url.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  return response;
}
