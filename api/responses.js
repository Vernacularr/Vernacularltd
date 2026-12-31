// The private responses page (/responses): people on the list type their email to get in, then reading
// and deciding on campaign form answers. The rules live in supabase/responses.sql; this only checks who
// is asking and passes it on. A sign-in is a cookie the page's own code can't read, good for 30 days.
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
import { createHash, randomBytes } from 'node:crypto';

const COOKIE = 'v_responses';
const MONTH = 30 * 86400;
const isEmail = (s) => /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(s) && s.length <= 200;
const isId = (s) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const cookie = (value, age) => `${COOKIE}=${value}; Path=/api/responses; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;

class Refused extends Error {} // a message from the database that is fine to show

async function rpc(name, args) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = await r.text();
  if (r.ok) return body ? JSON.parse(body) : null;
  let e = {};
  try { e = JSON.parse(body); } catch { /* not JSON */ }
  if (e.code === 'P0001') throw new Refused(e.message); // raised on purpose in responses.sql
  throw new Error(`Supabase ${name} ${r.status}: ${body}`);
}

// what each request from the page runs; t is the sign-in
const ACTIONS = {
  me: (t) => rpc('rv_me', { p_token: t }),
  list: (t, b) => rpc('rv_list', { p_token: t, p_from: Number.isInteger(b.from) ? b.from : 0 }),
  decide: (t, b) => rpc('rv_decide', { p_token: t, p_id: b.id, p_decision: text(b.decision, 20) }),
  notes: (t, b) => rpc('rv_notes', { p_token: t, p_id: b.id }),
  addNote: (t, b) => rpc('rv_note_add', { p_token: t, p_id: b.id, p_body: text(b.body, 5000) }),
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const fail = (code, error) => res.status(code).json({ ok: false, error });
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return fail(405, 'Use POST.'); }
  // only our own page may ask: a request from another site carries that site's address
  let from = '';
  try { from = new URL(req.headers.origin).host; } catch { /* missing or odd */ }
  if (!from || from !== req.headers.host) return fail(403, 'Open this from vernacularltd.com.');
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return fail(503, "This page isn't set up yet.");
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return fail(400, 'Bad request.');

  const email = text(b.email, 201).toLowerCase();
  try {
    if (b.action === 'enter') {
      if (!isEmail(email)) return fail(400, 'Check the email address.');
      const token = randomBytes(32).toString('base64url');
      const answer = await rpc('rv_enter', { p_email: email, p_token: sha(token) });
      if (answer !== 'in') return fail(403, "That email hasn't been given access. Check the spelling, or ask Vernacular to add it.");
      res.setHeader('Set-Cookie', cookie(token, MONTH));
      return res.status(200).json({ ok: true });
    }

    const token = /(?:^|;\s*)v_responses=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (b.action === 'signOut') {
      if (token) await rpc('rv_sign_out', { p_token: sha(token) });
      res.setHeader('Set-Cookie', cookie('', 0));
      return res.status(200).json({ ok: true });
    }
    if (!Object.hasOwn(ACTIONS, b.action)) return fail(400, 'Bad request.');
    if (!token) return fail(401, 'Please sign in.');
    if (['decide', 'notes', 'addNote'].includes(b.action) && !isId(b.id)) return fail(400, 'Bad request.');
    return res.status(200).json({ ok: true, data: await ACTIONS[b.action](sha(token), b) });
  } catch (e) {
    if (e instanceof Refused) return e.message === 'signed out' ? fail(401, 'Please sign in.') : fail(403, e.message);
    console.error('Responses', b.action, e);
    return fail(502, 'Something went wrong. Please try again.');
  }
}
