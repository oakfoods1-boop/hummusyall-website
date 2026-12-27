// Open days: the days Alon takes website orders for, and how many of each item he has for each day.
// He enters them on the private orders page; they are kept in Cloudflare KV (binding EXTRAS, key "current").
// Without the binding, or with no open day, the website takes no orders.
//
// Stored: { days: ['YYYY-MM-DD', ...], byDay: { 'YYYY-MM-DD': { itemId: count } }, window: '9 AM – 7 PM', updatedAt }
// The counts are what he has when he saves. What's left = count − items in paid website orders for that day
// placed since he saved (counted live from Square).
import menu from '../../data/menu.json';
import site from '../../data/site.json';
import { square } from './square.js';

const KEY = 'current';
const CACHE_KEY = 'https://cache.hummusyall.internal/extras-v2';
const CACHE_SECONDS = 30;
const items = [...menu.bowls, ...menu.extras].filter((i) => i.available);
const idByName = Object.fromEntries(items.map((i) => [(i.name + (i.size ? ` (${i.size})` : '')).toLowerCase(), i.id]));

export const todayNC = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
const minutesNC = (now = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  return Number(p.hour) * 60 + Number(p.minute);
};
export const extraWindow = (cfg) => String((cfg && cfg.window) || site.extraWindow || '').trim();

export async function readExtras(env) {
  if (!env.EXTRAS) return null;
  try { return JSON.parse((await env.EXTRAS.get(KEY)) || 'null'); } catch { return null; }
}

export async function writeExtras(env, cfg) {
  await env.EXTRAS.put(KEY, JSON.stringify(cfg));
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) await cache.delete(CACHE_KEY).catch(() => {});
}

// Days still open for ordering: today until the same-day cutoff (site.extraSameDayCutoff), later days all day.
export function openDays(cfg, now = new Date()) {
  const today = todayNC(now);
  const cut = site.extraSameDayCutoff || { hour: 17, minute: 0 };
  const sameDayOpen = minutesNC(now) < cut.hour * 60 + cut.minute;
  return ((cfg && cfg.days) || []).filter((d) => d > today || (d === today && sameDayOpen)).sort();
}

// What customers can order right now, or null when no day is open (see extrasStatus):
// { days: [...], window, remainingByDay: { day: { itemId: n } }, remaining: (first day's), unlimited: [itemId] }
// Days that are sold out are left out. unlimited = items without a Plan column (pita, kept frozen)
// that Alon didn't count, which can always be added.
// Holiday days from data/site.json (site.holiday): open until 11:59 PM the night before.
// site.holiday.stock = { itemId: count } (only these items can be ordered; null = no limit);
// perDay true = that many each day, false = one pile for all the holiday days together.
export function holidayDays(now = new Date()) {
  const h = site.holiday;
  if (!h || !Array.isArray(h.days)) return [];
  const today = todayNC(now);
  return h.days.filter((d) => d > today).sort();
}

// Items in paid website orders (not refunded) per day, for orders placed since `since`: { 'YYYY-MM-DD': { itemId: qty } }
async function soldByDay(env, days, since) {
  const want = {};
  for (const d of days) { want[`web-${d}-pickup`] = d; want[`web-${d}-delivery`] = d; }
  const sold = Object.fromEntries(days.map((d) => [d, {}]));
  let cursor, n = 0;
  do {
    const data = await square(env, '/v2/orders/search', {
      method: 'POST',
      body: { location_ids: [env.SQUARE_LOCATION_ID], cursor, limit: 200,
        query: { filter: { state_filter: { states: ['OPEN', 'COMPLETED'] }, date_time_filter: { created_at: { start_at: since } } } } },
    });
    for (const o of data.orders || []) {
      const d = want[o.reference_id || ''];
      if (!d || !(o.tenders || []).length || (o.refunds || []).length) continue;
      for (const li of o.line_items || []) {
        const id = idByName[String(li.name || '').toLowerCase()];
        if (id) sold[d][id] = (sold[d][id] || 0) + Number(li.quantity || 0);
      }
    }
    cursor = data.cursor; n += (data.orders || []).length;
  } while (cursor && n < 2000);
  return sold;
}

async function holidayStatus(env, now) {
  const days = holidayDays(now);
  if (!days.length) return null;
  const h = site.holiday;
  const stock = h.stock || {};
  const allDays = (h.days || []).slice().sort();
  const sold = env && env.SQUARE_ACCESS_TOKEN ? await soldByDay(env, allDays, h.salesFrom || '2026-12-01T00:00:00Z') : {};
  const unlimited = Object.keys(stock).filter((id) => stock[id] === null && items.some((i) => i.id === id));
  const leftFor = (dayList) => {
    const r = {};
    for (const [id, n] of Object.entries(stock)) {
      if (n === null || !items.some((i) => i.id === id)) continue;
      const used = dayList.reduce((t, d) => t + ((sold[d] || {})[id] || 0), 0);
      const left = Math.floor(Number(n) || 0) - used;
      if (left > 0) r[id] = left;
    }
    return r;
  };
  const remainingByDay = Object.fromEntries(days.map((d) => [d, leftFor(h.perDay ? [d] : allDays)]));
  return { days, window: String(h.window || site.extraWindow || ''), remaining: remainingByDay[days[0]], remainingByDay, unlimited,
    holiday: { name: h.name || '', discountPercent: Number(h.discountPercent) || 0, code: h.code || '', perDay: !!h.perDay, deliveryOnly: !!h.deliveryOnly } };
}

const tenDaysAgo = () => new Date(Date.now() - 10 * 864e5).toISOString();

export async function extrasStatus(env, now = new Date()) {
  const hol = await holidayStatus(env, now);
  if (hol) return hol;
  const cfg = await readExtras(env);
  const days = openDays(cfg, now);
  if (!cfg || !days.length) return null;
  const sold = env.SQUARE_ACCESS_TOKEN ? await soldByDay(env, days, cfg.updatedAt || tenDaysAgo()) : {};
  const remainingByDay = {};
  for (const d of days) {
    const left = {};
    for (const [id, n] of Object.entries((cfg.byDay || {})[d] || {})) {
      const l = Math.floor(Number(n) || 0) - ((sold[d] || {})[id] || 0);
      if (l > 0 && items.some((i) => i.id === id)) left[id] = l;
    }
    if (Object.keys(left).length) remainingByDay[d] = left;
  }
  const open = Object.keys(remainingByDay).sort();
  if (!open.length) return null;
  const counted = new Set(open.flatMap((d) => Object.keys((cfg.byDay || {})[d] || {})));
  const unlimited = items.filter((i) => !i.plan && !counted.has(i.id)).map((i) => i.id);
  return { days: open, window: extraWindow(cfg), remaining: remainingByDay[open[0]], remainingByDay, unlimited };
}

// Same as extrasStatus, shared for 30 seconds (for every page view's banner and the order page).
export async function cachedExtrasStatus(env, waitUntil) {
  if (!env.EXTRAS && !holidayDays().length) return null;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    const hit = await cache.match(CACHE_KEY).catch(() => null);
    if (hit) return hit.json();
  }
  const status = await extrasStatus(env); // a Square hiccup is passed on, so the page says "refresh" instead of "no days open"
  if (cache) {
    const put = cache.put(CACHE_KEY, new Response(JSON.stringify(status), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${CACHE_SECONDS}` } }));
    if (waitUntil) waitUntil(put.catch(() => {})); else await put.catch(() => {});
  }
  return status;
}

// For the private orders page: the saved settings plus what has sold so far.
export async function extrasAdminView(env) {
  const cfg = await readExtras(env);
  const open = openDays(cfg);
  const sold = open.length && env.SQUARE_ACCESS_TOKEN ? await soldByDay(env, open, cfg.updatedAt || tenDaysAgo()).catch(() => ({})) : {};
  return { enabled: !!env.EXTRAS, config: cfg, sold, open, defaultWindow: site.extraWindow || '' };
}
