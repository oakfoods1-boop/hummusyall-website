// Private: read or change the open days (password-protected by _middleware.js).
// GET  /api/admin/extras  →  { enabled, config, sold, open, defaultWindow }
// POST /api/admin/extras  { byDay: { 'YYYY-MM-DD': { itemId: n } }, window }  or  { off: true }
import menu from '../../../data/menu.json';
import site from '../../../data/site.json';
import { prettyDate } from '../../_lib/fulfillment.js';
import { readExtras, writeExtras, extrasAdminView, todayNC } from '../../_lib/extras.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const ids = new Set([...menu.bowls, ...menu.extras].filter((i) => i.available).map((i) => i.id));

export async function onRequestGet({ env }) {
  try { return json(await extrasAdminView(env)); } catch (e) { return json({ error: e.message }, 502); }
}

export async function onRequestPost({ request, env }) {
  if (!env.EXTRAS) return json({ error: 'Open days need a one-time setup in Cloudflare (KV binding EXTRAS).' }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  if (body.off) {
    const cfg = await readExtras(env);
    await writeExtras(env, { ...(cfg || {}), days: [], byDay: {}, updatedAt: new Date().toISOString() });
    return json(await extrasAdminView(env));
  }

  const today = todayNC();
  const byDay = {};
  for (const [d, list] of Object.entries(body.byDay || {}).slice(0, 14)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < today || Number.isNaN(Date.parse(d + 'T12:00:00Z'))) continue;
    const stock = {};
    for (const [id, n] of Object.entries(list || {})) {
      const v = Math.floor(Number(n));
      if (ids.has(id) && v > 0) stock[id] = Math.min(v, 500);
    }
    if (!Object.keys(stock).length) return json({ error: `Enter how many you have of at least one item for ${prettyDate(d)}, or untick that day.` }, 400);
    byDay[d] = stock;
  }
  const days = Object.keys(byDay).sort();
  if (!days.length) return json({ error: 'Pick at least one day.' }, 400);
  const window = String(body.window || site.extraWindow || '').replace(/\s+/g, ' ').trim().slice(0, 40);

  await writeExtras(env, { days, byDay, window, updatedAt: new Date().toISOString() });
  return json(await extrasAdminView(env));
}
