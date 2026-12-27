// Password protection for the private /admin pages and /api/admin routes.
// The password is the ADMIN_PASSWORD setting in Cloudflare. The browser shows its own sign-in box.
import { isLimited, countTry } from './limit.js';

const MAX_WRONG = 10, WRONG_SECONDS = 15 * 60; // 10 wrong passwords, then a 15-minute pause for that visitor
const plain = (text, status) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

// The browser sends the saved password along by itself, so changes must come from our own pages,
// not from another website open in the same browser.
function fromOurSite(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  return request.headers.get('Origin') === new URL(request.url).origin;
}

export async function requireAdmin({ request, env, next }) {
  const expected = env.ADMIN_PASSWORD || '';
  const header = request.headers.get('Authorization') || '';
  let given = '';
  if (header.startsWith('Basic ')) {
    try { given = atob(header.slice(6)).split(':').slice(1).join(':'); } catch { given = ''; }
  }
  if (header && (await isLimited(request, 'admin', MAX_WRONG))) return plain('Too many wrong passwords. Please try again in 15 minutes.', 429);
  if (expected && (await same(given, expected))) return fromOurSite(request) ? next() : plain('Not allowed from another website.', 403);
  if (header) await countTry(request, 'admin', WRONG_SECONDS);
  return new Response(expected ? 'Sign in required.' : 'Set ADMIN_PASSWORD in Cloudflare to use this page.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Hummus Yall orders", charset="UTF-8"', 'Cache-Control': 'no-store' },
  });
}

// Constant-time comparison so the password can't be guessed by timing.
async function same(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const ax = new Uint8Array(x), ay = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ax.length; i++) diff |= ax[i] ^ ay[i];
  return diff === 0;
}
