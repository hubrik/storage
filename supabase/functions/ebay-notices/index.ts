// Messages from eBay that someone closed their eBay account. Everything we keep about that account goes.
// eBay asks this of every app before it may be used with real accounts, and first checks that the address
// is ours with a question (GET). Each message is signed, and one that is not from eBay is refused.
// https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion
import { Buffer } from 'node:buffer';
import { createHash, createVerify } from 'node:crypto';
import { z } from 'npm:zod@4';
import { adminClient } from '../_shared/auth.ts';
import { errorResponse, json, requireEnv } from '../_shared/http.ts';
import { appAccess, publicKey } from '../_shared/own-ebay.ts';
import { serve } from '../_shared/sentry.ts';

const signatureSchema = z.object({
  kid: z.string().regex(/^[0-9a-zA-Z-]{1,100}$/),
  signature: z.string(),
});
const messageSchema = z.object({
  metadata: z.object({ topic: z.string() }),
  notification: z.object({
    data: z.object({ userId: z.string().min(1), username: z.string().nullish() }),
  }),
});

const keys = new Map<string, string>();
async function keyFor(kid: string): Promise<string | null> {
  const known = keys.get(kid);
  if (known) return known;
  const key = await publicKey(await appAccess(), kid);
  if (key) keys.set(kid, key);
  return key;
}

async function isFromEbay(raw: string, header: string | null): Promise<boolean> {
  let signed: z.infer<typeof signatureSchema>;
  try {
    signed = signatureSchema.parse(JSON.parse(Buffer.from(header ?? '', 'base64').toString()));
  } catch {
    return false;
  }
  const key = await keyFor(signed.kid);
  if (!key) return false;
  return createVerify('sha1').update(raw).verify(key, signed.signature, 'base64');
}

serve('ebay-notices', async (req) => {
  if (req.method === 'GET') {
    const code = new URL(req.url).searchParams.get('challenge_code');
    if (!code) return errorResponse('Nothing asked', 400);
    const answer = createHash('sha256')
      .update(code)
      .update(requireEnv('EBAY_NOTICE_TOKEN'))
      .update(requireEnv('EBAY_NOTICE_URL'))
      .digest('hex');
    return json({ challengeResponse: answer });
  }
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  try {
    const raw = await req.text();
    if (!(await isFromEbay(raw, req.headers.get('x-ebay-signature'))))
      return errorResponse('Not a message from eBay', 412);
    const message = messageSchema.parse(JSON.parse(raw));
    if (message.metadata.topic === 'MARKETPLACE_ACCOUNT_DELETION') {
      const { userId, username } = message.notification.data;
      const { error } = await adminClient().rpc('own_ebay_closed', {
        p_ebay_user_id: userId,
        p_username: username ?? null,
      });
      if (error) throw new Error(error.message);
    }
    return json({ received: true });
  } catch (e) {
    // eBay sends it again.
    console.error('ebay-notices', e);
    return errorResponse('Could not handle that', 500);
  }
});
