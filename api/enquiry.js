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
  const kind = typeof body?.kind === 'string' && Object.hasOwn(KINDS, body.kind) ? body.kind : null;
  if (!kind) return { error: 'Unknown form.' };
  const fields = Array.isArray(body.fields) ? body.fields.slice(0, MAX_FIELDS) : [];
  const rows = fields
    .map((f) => ({ label: clean(f?.label, MAX_LABEL), value: clean(f?.value, MAX_VALUE), ...(COLUMNS.includes(f?.key) ? { key: f.key } : {}) }))
    .filter((f) => f.label && f.value);
  if (!rows.length) return { error: 'The form was empty.' };
  return { kind, rows, page: clean(body.page, 200), info: extract(rows) };
}

const C = {
  black: '#171715', white: '#FFFFFF', alabaster: '#F2EEE3', well: '#FAF8F3',
  orange: '#F75115', cyan: '#10D1EB', purple: '#925CF8', yellow: '#FDC319',
  ink: '#45433F', mute: '#6E6B64', line: '#E6E2D8',
  step1: '#242320', step2: '#2C2B28', step3: '#353430',
};
const KIND_COLOR = { brand: C.orange, agency: C.cyan, creator: C.purple, note: C.yellow };
const FONT = "'Outfit',Arial,Helvetica,sans-serif";
const fill = (c) => `background-color:${c};background-image:linear-gradient(${c},${c})`;

function stepMark() {
  const cols = [15, 18, 36, 21];
  const grid = [
    [null, null, null, C.orange],
    [null, null, C.step3, null],
    [null, C.step2, null, null],
    [C.step1, null, null, null],
  ];
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${grid.map((row) =>
    `<tr>${row.map((c, i) => `<td width="${cols[i]}" height="18" style="width:${cols[i]}px;height:18px;padding:0;font-size:0;line-height:0;${c ? fill(c) : ''}">&nbsp;</td>`).join('')}</tr>`).join('')}</table>`;
}

export function buildEmail({ kind, rows, page, info }, id) {
  const subject = `${KINDS[kind]} from ${info.name || 'Someone'}`.slice(0, 150);
  const link = id ? `${SITE}/team?id=${id}` : '';
  const text = `${KINDS[kind]} from the website\n${page ? `Page: ${page}\n` : ''}${link ? `Open in the team dashboard: ${link}\n` : ''}\n` +
    rows.map((r) => `${r.label}:\n${r.value}\n`).join('\n');

  const kColor = KIND_COLOR[kind] || C.orange;
  const square = `<span style="display:inline-block;width:8px;height:8px;${fill(kColor)};vertical-align:middle;margin-right:8px"></span>`;
  const subParts = [info.company, info.email, page ? `Sent from ${page}` : null].filter(Boolean);

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
u + .body .gm-screen{background:#000;mix-blend-mode:screen}
u + .body .gm-diff{background:#000;mix-blend-mode:difference}
</style></head>
<body class="body" style="margin:0;padding:0;background:${C.alabaster}">
<div style="display:none;max-height:0;overflow:hidden">${esc(KINDS[kind])} from ${esc(info.name || 'the website')}${info.company ? ` (${esc(info.company)})` : ''}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}">
<tr><td align="center" style="padding:28px 10px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};border:1px solid ${C.line};border-radius:8px;overflow:hidden;font-family:${FONT};color:${C.black}">

<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
    <td style="padding:24px 20px 24px 28px;vertical-align:bottom">
      <img src="${SITE}/img/wordmark.png" width="166" height="40" alt="Vernacular" style="display:block;width:166px;height:40px;border:0">
      <div class="gm-screen" style="margin-top:8px"><div class="gm-diff" style="font-size:13px;line-height:18px;color:#A8A49B;font-family:${FONT}">Website enquiry</div></div>
    </td>
    <td align="right" style="padding:0;vertical-align:bottom">${stepMark()}</td>
  </tr></table>
</td></tr>

<tr><td style="padding:28px 28px 0">
  <div style="font-size:13px;line-height:18px;font-weight:600;color:${C.black}">${square}${esc(KINDS[kind])}</div>
  <div style="margin-top:12px;font-size:28px;line-height:34px;font-weight:700;letter-spacing:-0.8px;color:${C.black}">${esc(info.name || 'New submission')}</div>
  ${subParts.length ? `<div style="margin-top:6px;font-size:14px;line-height:20px;color:${C.mute}">${subParts.map(esc).join(' &middot; ')}</div>` : ''}
</td></tr>

<tr><td style="padding:22px 28px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-top:1.5px solid ${C.black}">
  ${rows.map((r) => `<tr>
    <td style="padding:11px 16px 11px 0;border-bottom:1px solid ${C.line};vertical-align:top;width:34%;font-size:13.5px;line-height:20px;color:${C.mute}">${esc(r.label)}</td>
    <td style="padding:11px 0;border-bottom:1px solid ${C.line};vertical-align:top;font-size:13.5px;line-height:20px;color:${C.black};white-space:pre-wrap;word-break:break-word">${esc(r.value)}</td></tr>`).join('\n')}
  </table>
</td></tr>

${link ? `<tr><td style="padding:26px 28px 32px">
  <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
    <td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:5px"><a href="${esc(link)}" style="${fill(C.orange)};border-radius:5px;display:inline-block;padding:13px 22px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none"><span class="gm-screen"><span class="gm-diff" style="color:${C.white}">Open in /team</span></span></a></td>
  </tr></table>
</td></tr>` : '<tr><td style="height:28px;font-size:0;line-height:0">&nbsp;</td></tr>'}

<tr><td style="background:${C.well};padding:16px 28px;border-top:1px solid ${C.line}">
  <div style="font-size:12px;line-height:18px;color:${C.mute}">Sent by vernacularltd.com${info.email ? ` &middot; Reply directly to reach ${esc(info.name || info.email)}.` : '.'}</div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;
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
