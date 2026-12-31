// A buyer's order page, reached with the secret token in their order link. Public; no sign-in.
// POST { token } returns the order and the collection times on offer;
// POST { token, window_id } books (or moves) their collection time;
// POST { token, arrived: true } or { token, problem } is about a thing that its owner sent them.
import { adminClient } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { rateLimit } from '../_shared/rate-limit.ts';
import { serve } from '../_shared/sentry.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asId = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null);

serve('storefront-order', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  const body = (await req.json().catch(() => null)) as {
    token?: unknown;
    window_id?: unknown;
    arrived?: unknown;
    problem?: unknown;
  } | null;
  const token = asId(body?.token);
  if (!token) return errorResponse('No such order', 404);
  const db = adminClient();
  const limited = await rateLimit(db, req, 'order', 60, 60);
  if (limited) return limited;

  if (body?.window_id !== undefined) {
    const windowId = asId(body.window_id);
    if (!windowId) return errorResponse('Pick one of the offered times', 400);
    const booked = await db.rpc('book_buyer_collection', { p_token: token, p_window_id: windowId });
    if (booked.error) {
      const known = ['22023', '23514'].includes(booked.error.code ?? '');
      return errorResponse(
        known ? booked.error.message : 'Could not book that time',
        known ? 409 : 500,
      );
    }
  }

  if (body?.arrived === true || typeof body?.problem === 'string') {
    const said = await db.rpc('buyer_says', {
      p_token: token,
      p_arrived: body.arrived === true,
      p_problem: typeof body.problem === 'string' ? body.problem : null,
    });
    if (said.error) {
      const known = said.error.code === '22023';
      return errorResponse(known ? said.error.message : 'Could not save that', known ? 409 : 500);
    }
  }

  const order = await db.rpc('buyer_order', { p_token: token });
  if (order.error) return errorResponse('Could not load the order', 500);
  const { state, sending } = order.data as { state: string; sending?: unknown };
  let slots: unknown[] = [];
  if (state === 'paid' && !sending) {
    const open = await db.rpc('buyer_collection_slots', { p_token: token });
    if (open.error) return errorResponse('Could not load collection times', 500);
    slots = open.data as unknown[];
  }
  return json({ order: order.data, slots });
});
