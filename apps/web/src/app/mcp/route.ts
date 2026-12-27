import { createMcpHandler, requireBearerAuth } from '@modelcontextprotocol/server';
import { RESOURCE_METADATA_URL, verifyAccessToken } from '@/lib/ai/access';
import { makeServer } from '@/lib/ai/server';

/** Reading photos and asking our own AI can take a while. */
export const maxDuration = 60;

const authorize = requireBearerAuth({
  verifier: { verifyAccessToken },
  resourceMetadataUrl: RESOURCE_METADATA_URL,
});
const mcp = createMcpHandler(makeServer, { onerror: (e) => console.error('mcp', e) });

/** For web pages that connect an AI themselves. There are no cookies here, only a token they hold. */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': '*, Authorization',
  'Access-Control-Expose-Headers': 'WWW-Authenticate',
};

/** Where a customer's own AI works with their things. */
async function serve(request: Request): Promise<Response> {
  const auth = await authorize(request);
  const answer = auth instanceof Response ? auth : await mcp.fetch(request, { authInfo: auth });
  const headers = new Headers(answer.headers);
  for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
  return new Response(answer.body, { status: answer.status, headers });
}

export { serve as DELETE, serve as GET, serve as POST };
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
