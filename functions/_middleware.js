// Runs on every page view:
// - every HTML page gets the current skipped Sundays (set on the private orders page), so the
//   "Next delivery" date is right without rebuilding the site;
// - the homepage also gets the open days (HY.openNow) and this week's markets (operations sheet Plan tab) swapped in.
// Everything else (files, /api/…) passes straight through. If KV or the sheet can't be read,
// the built version (site.json skipDates, "coming soon" markets) is shown.
import marketsData from '../data/markets.json';
import { getPlan } from './_lib/plan.js';
import { skipDates } from './_lib/skip.js';
import { cachedExtrasStatus } from './_lib/extras.js';
import { scheduleFromPlan, scheduleBlocks } from '../lib/schedule.mjs';

const { markets } = marketsData;
const HOME = new Set(['/', '/index.html']);
const isPage = (p) => !p.startsWith('/api/') && (p.endsWith('/') || p.endsWith('.html') || !/\.[a-z0-9]+$/i.test(p));

// Browser protections on every response: no showing our pages inside other sites, no file-type guessing,
// always HTTPS, and no access to camera/microphone/location. (A _headers file wouldn't apply here,
// because every request goes through this function.)
const SECURITY = {
  'Content-Security-Policy': "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000',
};

export async function onRequest(ctx) {
  const res = await handle(ctx);
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
  if (new URL(ctx.request.url).pathname.startsWith('/admin')) out.headers.set('Cache-Control', 'private, no-store');
  return out;
}

// iPhones only play a video when the server can send it in pieces ("Range" requests), which the file hosting may not do.
async function videoPiece(request, next) {
  const full = new Request(request);
  ['range', 'if-range', 'if-none-match', 'if-modified-since'].forEach((h) => full.headers.delete(h));
  const res = await next(full);
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (res.status !== 200 || !m || (!m[1] && !m[2])) return res;
  const data = await res.arrayBuffer(), size = data.byteLength;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  const headers = new Headers(res.headers);
  headers.delete('content-encoding');
  headers.set('Accept-Ranges', 'bytes');
  if (start > end) { headers.set('Content-Range', `bytes */${size}`); headers.delete('content-length'); return new Response(null, { status: 416, headers }); }
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(data.slice(start, end + 1), { status: 206, headers });
}

async function handle({ request, next, env, waitUntil }) {
  const url = new URL(request.url);
  if (request.method === 'GET' && /\.(mp4|webm)$/.test(url.pathname) && request.headers.has('range')) return videoPiece(request, next);
  if (request.method !== 'GET' || !isPage(url.pathname)) return next();
  const home = HOME.has(url.pathname);
  // Ask for the full page (not "unchanged since last time"), so the dates and schedule are always fresh.
  const fresh = new Request(request);
  fresh.headers.delete('if-none-match');
  fresh.headers.delete('if-modified-since');
  // The open days come with the homepage so the big day name shows right away; if Square is slow the page asks again itself.
  const noAnswer = new Promise((r) => setTimeout(r, 1200));
  const [res, skip, plan, open] = await Promise.all([
    next(fresh),
    skipDates(env).catch(() => null),
    home ? getPlan(env, waitUntil).catch(() => null) : null,
    home ? Promise.race([cachedExtrasStatus(env, waitUntil).catch(() => undefined), noAnswer]) : undefined,
  ]);
  if (!(res.headers.get('content-type') || '').includes('text/html')) return res;

  let rw = new HTMLRewriter();
  if (skip || open !== undefined) {
    const js = '<script>if(window.HY&&HY.site){' + (skip ? `HY.site.skipDates=${JSON.stringify(skip)};` : '') +
      (open !== undefined ? `HY.openNow=${JSON.stringify({ extras: open }).replace(/</g, '\\u003c')};` : '') + '}</script>';
    // Right after the page data script, before /js/site.js runs.
    rw = rw.on('script[src^="/js/site.js"]', { element(el) { el.before(js, { html: true }); } });
  }
  if (plan && Array.isArray(plan.markets)) {
    const blocks = scheduleBlocks(scheduleFromPlan(plan.markets, markets), markets);
    rw = rw.on('[data-sched]', {
      element(el) {
        const f = blocks[el.getAttribute('data-sched')];
        if (f) el.setInnerContent(f(), { html: true });
      },
    });
  }
  const out = rw.transform(res);
  const headers = new Headers(out.headers);
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  headers.delete('etag');
  headers.delete('last-modified');
  return new Response(out.body, { status: out.status, headers });
}
