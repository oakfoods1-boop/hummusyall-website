// POST /api/form  — catering inquiries, job applications and homepage email sign-ups (tab "Email sign-ups").
// Forwards each submission to a Google Apps Script web app (see integrations/forms-to-sheet.gs),
// which adds it to a Google Sheet and emails Alon.
//
// Needs in Cloudflare Pages settings:  FORM_WEBHOOK_URL  (the Apps Script web app URL)
//                                       FORM_SECRET       (any long random text; same value set in the Apps Script)
import { isLimited, countTry } from '../_lib/limit.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const FORMS = { catering: 'Catering inquiry', jobs: 'Job application', signup: 'Email sign-ups' };

// Only the questions on our forms are passed on, so nobody can add their own columns to the sheet.
const FIELDS = new Set(['form', 'firstName', 'lastName', 'email', 'phone', 'company', 'services', 'eventDate', 'eventTime', 'guests', 'budget',
  'message', 'roles', 'days', 'canStart', 'car', 'license', 'experience', 'servsafe', 'town', 'heardFrom', 'heardDetails', 'source']);
// Text starting with = + - @ would run as a formula in Google Sheets; the leading ' makes it plain text.
const safeText = (s) => (/^\s*[=+\-@]/.test(s) && !/^\+?[\d\s().-]+$/.test(s) ? "'" + s : s);

export async function onRequestPost({ request, env }) {
  if (await isLimited(request, 'form', 5)) return json({ error: 'Too many messages. Please try again later.' }, 429);
  let data;
  try { data = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (!data || typeof data !== 'object') return json({ error: 'Invalid request.' }, 400);
  if (data.website) return json({ ok: true }); // spam trap filled in by bots
  if (!FORMS[data.form]) return json({ error: 'Unknown form.' }, 400);
  if ((data.form !== 'signup' && !data.firstName) || !data.email || !/^\S+@\S+\.\S+$/.test(data.email)) return json({ error: 'Missing required fields.' }, 400);
  if (!env.FORM_WEBHOOK_URL) return json({ error: 'Forms are not connected yet.' }, 503);

  const clean = {};
  for (const [k, v] of Object.entries(data)) {
    if (!FIELDS.has(k) || (data.form === 'signup' && k !== 'form' && k !== 'email')) continue;
    clean[k] = safeText((Array.isArray(v) ? v.join(', ') : String(v)).slice(0, 4000));
  }
  clean.formTitle = FORMS[data.form];
  clean.submittedAt = new Date().toISOString();

  await countTry(request, 'form', 60 * 60);
  const res = await fetch(env.FORM_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: env.FORM_SECRET || '', submission: clean }),
    redirect: 'follow',
  });
  if (!res.ok) return json({ error: 'Could not save your message.' }, 502);
  return json({ ok: true });
}
