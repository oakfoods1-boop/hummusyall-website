// Simple per-visitor limits, kept in Cloudflare's cache (no cost, no quota, clears itself).
// It slows down password guessing and form/checkout spam; if the cache isn't available nothing is blocked.
// Counts are kept per Cloudflare location, so this is a brake, not an exact counter.
const store = () => (typeof caches !== 'undefined' ? caches.default : null);
const keyFor = (request, name) =>
  `https://cache.hummusyall.internal/limit/${name}/${encodeURIComponent(request.headers.get('CF-Connecting-IP') || 'unknown')}`;

async function read(key) {
  try {
    const hit = await store()?.match(key);
    const v = hit ? await hit.json() : null;
    return v && v.until > Date.now() ? v : null;
  } catch { return null; }
}

// True when this visitor has already used up `max` tries.
export async function isLimited(request, name, max) {
  const v = await read(keyFor(request, name));
  return !!v && v.n >= max;
}

// Count one try; the count clears `seconds` after the first one.
export async function countTry(request, name, seconds) {
  const cache = store();
  if (!cache) return;
  const key = keyFor(request, name);
  const v = (await read(key)) || { n: 0, until: Date.now() + seconds * 1000 };
  v.n += 1;
  const left = Math.max(1, Math.ceil((v.until - Date.now()) / 1000));
  await cache.put(key, new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${left}` } })).catch(() => {});
}
