import { AUTH_SERVER, MCP_URL } from '@/lib/ai/access';

/** Tells an AI who signs customers in (RFC 9728). It looks here and at /mcp behind this. */
export function GET() {
  return Response.json(
    {
      resource: MCP_URL.href,
      resource_name: 'STOR.IST',
      authorization_servers: [AUTH_SERVER],
      bearer_methods_supported: ['header'],
      scopes_supported: ['email'],
    },
    { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' } },
  );
}
