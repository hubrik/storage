import 'server-only';
import { createStorageClient, type StorageClient } from '@storage/api';
import {
  getOAuthProtectedResourceMetadataUrl,
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import { env } from '../env';
import { publicClient } from '../supabase/public';

/** The address a customer gives their AI. */
export const MCP_URL = new URL('/mcp', env.NEXT_PUBLIC_SITE_URL);
/** Where an AI reads how to sign in here. */
export const RESOURCE_METADATA_URL = getOAuthProtectedResourceMetadataUrl(MCP_URL);
/** Supabase Auth, which signs the customer in and gives the AI its token. */
export const AUTH_SERVER = `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`;

/** Acts as the customer: the database checks everything it asks for, as for the website. */
export const clientFor = (token: string): StorageClient =>
  createStorageClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

const claimsSchema = z.object({
  sub: z.uuid(),
  iss: z.literal(AUTH_SERVER),
  exp: z.number(),
  role: z.literal('authenticated'),
  /** Only on a token given to an app the customer said yes to, never on the website's own. */
  client_id: z.string().min(1),
});

const refused = (why: string) => new OAuthError(OAuthErrorCode.InvalidToken, why);

export async function verifyAccessToken(token: string): Promise<AuthInfo> {
  const { data, error } = await publicClient().auth.getClaims(token);
  const claims = claimsSchema.safeParse(data?.claims);
  if (error || !claims.success) throw refused('Sign in to STOR.IST again.');
  const { sub, exp, client_id } = claims.data;
  // The token itself lasts an hour, also when the customer disconnects the AI before that. Without
  // the plan the AI stays connected, and each tool says what is wrong.
  const asked = await clientFor(token).from('profiles').select('id').eq('id', sub).maybeSingle();
  if (asked.error?.hint === 'ai_ended') throw refused(asked.error.message);
  return { token, clientId: client_id, scopes: [], expiresAt: exp, extra: { userId: sub } };
}
