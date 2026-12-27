// GET /api/extras  →  { extras: null } or { extras: { days, window, remaining: { itemId: n } } }
// The days open for website orders and what's left for each (see functions/_lib/extras.js).
import { cachedExtrasStatus } from '../_lib/extras.js';

export async function onRequestGet({ env, waitUntil }) {
  let extras;
  try { extras = await cachedExtrasStatus(env, waitUntil); } catch (e) {
    console.log('open days: status failed', e.message);
    return new Response('{"error":"Could not load the open days."}', { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  return new Response(JSON.stringify({ extras }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
