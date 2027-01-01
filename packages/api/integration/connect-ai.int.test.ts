import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { newCustomer } from './customers';
import { API_URL, PUBLISHABLE_KEY, serviceClient } from './setup';

const CALLBACK = 'https://ai.example.com/callback';

const call = (path: string, token: string, method = 'GET', body?: unknown) =>
  fetch(`${API_URL}${path}`, {
    method,
    headers: {
      apikey: PUBLISHABLE_KEY,
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** A customer with the plan, and the token of an AI they said yes to. */
async function withAi(name: string) {
  const { id, email, db } = await newCustomer(name);
  const svc = serviceClient();
  const plan = async (on: boolean) => {
    const { error } = await svc.from('profiles').update({ home_unlimited: on }).eq('id', id);
    if (error) throw new Error(error.message);
  };
  await plan(true);

  const registered = await fetch(`${API_URL}/auth/v1/oauth/clients/register`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'An AI',
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: 'none',
    }),
  });
  const { client_id } = z.object({ client_id: z.string() }).parse(await registered.json());
  const verifier = randomBytes(32).toString('base64url');
  const ask = await fetch(
    `${API_URL}/auth/v1/oauth/authorize?${new URLSearchParams({
      client_id,
      redirect_uri: CALLBACK,
      response_type: 'code',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: 'https://stor.example.com/mcp',
    })}`,
    { redirect: 'manual' },
  );
  const request = new URL(ask.headers.get('location')!).searchParams.get('authorization_id')!;
  // Looking at it ties the request to this customer.
  await db.auth.oauth.getAuthorizationDetails(request);
  const yes = await db.auth.oauth.approveAuthorization(request, { skipBrowserRedirect: true });
  if (yes.error) throw yes.error;
  const given = await fetch(`${API_URL}/auth/v1/oauth/token`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE_KEY },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: new URL(yes.data.redirect_url).searchParams.get('code')!,
      client_id,
      redirect_uri: CALLBACK,
      code_verifier: verifier,
    }),
  });
  const { access_token } = z.object({ access_token: z.string() }).parse(await given.json());
  return { id, email, db, plan, clientId: client_id, token: access_token };
}

describe('a customer’s own AI', () => {
  it('is let in by our functions while there is a plan and it is connected', async () => {
    const { db, plan, clientId, token } = await withAi('Aida');
    // Signed in, but there is no such thing: any other answer than "Sign in first".
    const cancelOrder = () =>
      call('/functions/v1/cancel-order', token, 'POST', { order_id: randomUUID() });
    expect((await cancelOrder()).status).not.toBe(401);
    await plan(false);
    expect((await cancelOrder()).status).toBe(401);
    expect((await call('/rest/v1/items?select=id', token)).status).toBe(403);
    await plan(true);
    expect((await call('/rest/v1/items?select=id', token)).status).toBe(200);

    const { error } = await db.auth.oauth.revokeGrant({ clientId });
    expect(error).toBeNull();
    expect((await cancelOrder()).status).toBe(401);
    expect((await call('/rest/v1/items?select=id', token)).status).toBe(401);
  });

  it('cannot take the account away from the person', async () => {
    const { email, token } = await withAi('Lock');
    const refused = [
      await call('/functions/v1/delete-account', token, 'POST', {}),
      await call('/functions/v1/change-main-email', token, 'POST', { email: 'x@storage.test' }),
      // Supabase Auth's own: another password or email, a second step, signing everyone out.
      await call('/auth/v1/user', token, 'PUT', { password: 'another-password' }),
      await call('/auth/v1/user', token, 'PUT', { email: `x-${email}` }),
      await call('/auth/v1/factors', token, 'POST', { factor_type: 'totp' }),
      await call('/auth/v1/logout?scope=global', token, 'POST'),
    ];
    expect(refused.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 403]);
  });

  it('leaves to the person what lets someone in or moves money', async () => {
    const { token } = await withAi('Hands');
    const refused = [
      await call('/functions/v1/payout-onboarding', token, 'POST', {}),
      await call('/functions/v1/billing-card', token, 'POST', {}),
      await call('/functions/v1/home-plan', token, 'POST', { action: 'start' }),
      await call('/rest/v1/rpc/invite_to_team', token, 'POST', {
        p_email: 'friend@storage.test',
        p_role: 'manage',
      }),
      await call('/rest/v1/rpc/request_email_code', token, 'POST', {
        p_email: 'extra@storage.test',
      }),
    ];
    expect(refused.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
  });
});
