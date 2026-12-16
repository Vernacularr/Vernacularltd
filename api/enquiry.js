// Website enquiries: every form on the site posts here. Each enquiry is saved to the team's
// database (Supabase) and emailed to the team (Resend), with a link to open it in /team.
// Runs on Vercel as a serverless function. Environment variables in the Vercel project:
//   RESEND_API_KEY             sends the email (vernacularltd.com is verified in Resend)
//   SUPABASE_URL               the Supabase project URL
//   SUPABASE_SERVICE_ROLE_KEY  lets this function write enquiries (never sent to the browser)
// Either half keeps working if the other is missing or down.

const TO = 'contact@vernacularltd.com';
const FROM = 'Vernacular Website <website@vernacularltd.com>';
const SITE = 'https://www.vernacularltd.com';
const KINDS = { brand: 'Brand enquiry', agency: 'Agency enquiry', creator: 'Creator application', note: 'General note' };
const MAX_FIELDS = 40, MAX_LABEL = 80, MAX_VALUE = 4000;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const isEmail = (s) => /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(s);

// The database's named columns an answer can be filed under (forms built in /team say which).
const COLUMNS = ['name', 'email', 'phone', 'company', 'role', 'heard_from', 'handle', 'other_handles', 'platform', 'followers', 'location', 'content_type'];

// Reads the form's answers into the database's named columns: by the column a form question names,
// otherwise by their labels on the site.
export function extract(rows) {
  const get = (re, test = () => true) => rows.find((r) => re.test(r.label) && test(r.value))?.value || null;
  const emailish = get(/e-?mail/i, isEmail);
  const keyed = Object.fromEntries(rows.filter((r) => r.key).map((r) => [r.key, r.value]));
  if (keyed.email && !isEmail(keyed.email)) delete keyed.email;
  if (keyed.email) keyed.email = keyed.email.toLowerCase();
  if (rows.some((r) => r.key)) return { ...Object.fromEntries(COLUMNS.map((c) => [c, null])), ...keyed };
  return {
    name: rows.find((r) => /name/i.test(r.label) && !/company|brand/i.test(r.label))?.value || null,
    email: emailish ? emailish.toLowerCase() : null,
    phone: get(/phone|whatsapp/i, (v) => !isEmail(v)),
    company: get(/company|brand/i),
    role: get(/your role/i),
    heard_from: get(/hear/i),
    handle: get(/main social/i),
    other_handles: get(/other social/i),
    platform: get(/platform/i),
    followers: get(/follower/i),
    location: get(/based/i),
    content_type: get(/kind of content/i),
  };
}

export function readForm(body) {
  const kind = KINDS[body?.kind] ? body.kind : null;
  if (!kind) return { error: 'Unknown form.' };
  const fields = Array.isArray(body.fields) ? body.fields.slice(0, MAX_FIELDS) : [];
  const rows = fields
    .map((f) => ({ label: clean(f?.label, MAX_LABEL), value: clean(f?.value, MAX_VALUE), ...(COLUMNS.includes(f?.key) ? { key: f.key } : {}) }))
    .filter((f) => f.label && f.value);
  if (!rows.length) return { error: 'The form was empty.' };
  return { kind, rows, page: clean(body.page, 200), info: extract(rows) };
}

export function buildEmail({ kind, rows, page, info }, id) {
  const subject = `${KINDS[kind]} from ${info.name || 'Someone'}`.slice(0, 150);
  const link = id ? `${SITE}/team?id=${id}` : '';
  const text = `${KINDS[kind]} from the website\n${page ? `Page: ${page}\n` : ''}${link ? `Open in the team dashboard: ${link}\n` : ''}\n` +
    rows.map((r) => `${r.label}:\n${r.value}\n`).join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1b1b1a">
<p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#f7561b">${esc(KINDS[kind])}</p>
${page ? `<p style="margin:0 0 18px;font-size:12px;color:#8e8a83">Sent from ${esc(page)}</p>` : ''}
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:640px">
${rows.map((r) => `<tr><td style="padding:10px 16px 10px 0;vertical-align:top;color:#8e8a83;white-space:nowrap;border-top:1px solid #eee">${esc(r.label)}</td><td style="padding:10px 0;border-top:1px solid #eee;white-space:pre-wrap">${esc(r.value)}</td></tr>`).join('\n')}
</table>
${link ? `<p style="margin:22px 0 0"><a href="${esc(link)}" style="display:inline-block;background:#1b1b1a;color:#f2eee4;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:14px">Open in the team dashboard</a></p>` : ''}
</div>`;
  return { from: FROM, to: [TO], subject, text, html, ...(info.email ? { reply_to: info.email } : {}) };
}

// ── Supabase (PostgREST) ────────────────────────────────────────────────────────────────────
function db() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  // new-style secret keys (sb_secret_…) go in apikey only; legacy service_role JWTs also go in Authorization
  const headers = { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
  return {
    async insert(row) {
      const r = await fetch(`${url}/rest/v1/enquiries`, { method: 'POST', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify(row) });
      if (!r.ok) throw new Error(`Supabase insert ${r.status}: ${await r.text().catch(() => '')}`);
      return (await r.json())[0]?.id || null;
    },
    async markSent(id) {
      const r = await fetch(`${url}/rest/v1/enquiries?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers, body: JSON.stringify({ email_sent: true }) });
      if (!r.ok) throw new Error(`Supabase update ${r.status}`);
    },
  };
}

async function sendEmail(email) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(email),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text().catch(() => '')}`);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false, error: 'Use POST.' }); }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') return res.status(400).json({ ok: false, error: 'Bad request.' });

  // spam guards: a hidden field people never fill in, and a form sent impossibly fast after the page loaded
  if (clean(body.website, 200)) return res.status(200).json({ ok: true });
  if (Number(body.elapsed) > 0 && Number(body.elapsed) < 1500) return res.status(200).json({ ok: true });

  const form = readForm(body);
  if (form.error) return res.status(400).json({ ok: false, error: form.error });

  // 1. save it, so it is on the dashboard even if the email fails
  const store = db();
  let id = null, saved = false;
  if (store) {
    try {
      id = await store.insert({ kind: form.kind, page: form.page || null, fields: form.rows, ...form.info });
      saved = true;
    } catch (e) { console.error('Enquiry not saved', e); }
  }

  // 2. email the team
  let emailed = false;
  try { await sendEmail(buildEmail(form, id)); emailed = true; } catch (e) { console.error('Enquiry email failed', e); }
  if (emailed && id) { try { await store.markSent(id); } catch (e) { console.error(e); } }

  if (saved || emailed) return res.status(200).json({ ok: true });
  return res.status(502).json({ ok: false, error: 'Could not send right now.' });
}
