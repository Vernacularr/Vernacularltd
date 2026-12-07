// Website enquiries: every form on the site posts here, and this emails the enquiry to the team through Resend.
// Runs on Vercel as a serverless function. Needs RESEND_API_KEY in the Vercel project's environment variables,
// and vernacularltd.com verified as a sending domain in Resend.

const TO = 'contact@vernacularltd.com';
const FROM = 'Vernacular Website <website@vernacularltd.com>';
const KINDS = { brand: 'Brand enquiry', agency: 'Agency enquiry', creator: 'Creator application', note: 'General note' };
const MAX_FIELDS = 20, MAX_LABEL = 80, MAX_VALUE = 4000;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const isEmail = (s) => /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(s);

export function buildEmail(body) {
  const kind = KINDS[body?.kind] ? body.kind : null;
  if (!kind) return { error: 'Unknown form.' };
  const fields = Array.isArray(body.fields) ? body.fields.slice(0, MAX_FIELDS) : [];
  const rows = fields
    .map((f) => ({ label: clean(f?.label, MAX_LABEL), value: clean(f?.value, MAX_VALUE) }))
    .filter((f) => f.label && f.value);
  if (!rows.length) return { error: 'The form was empty.' };

  // reply-to: the visitor's email, when the form has one, so replying from the inbox reaches them
  const emailRow = rows.find((r) => /e-?mail/i.test(r.label) && isEmail(r.value));
  const nameRow = rows.find((r) => /name/i.test(r.label) && !/company|brand/i.test(r.label));
  const who = nameRow ? nameRow.value : 'Someone';
  const subject = `${KINDS[kind]} from ${who}`.slice(0, 150);
  const page = clean(body.page, 200);

  const text = `${KINDS[kind]} from the website\n${page ? `Page: ${page}\n` : ''}\n` +
    rows.map((r) => `${r.label}:\n${r.value}\n`).join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1b1b1a">
<p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#f7561b">${esc(KINDS[kind])}</p>
${page ? `<p style="margin:0 0 18px;font-size:12px;color:#8e8a83">Sent from ${esc(page)}</p>` : ''}
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:640px">
${rows.map((r) => `<tr><td style="padding:10px 16px 10px 0;vertical-align:top;color:#8e8a83;white-space:nowrap;border-top:1px solid #eee">${esc(r.label)}</td><td style="padding:10px 0;border-top:1px solid #eee;white-space:pre-wrap">${esc(r.value)}</td></tr>`).join('\n')}
</table></div>`;

  return { email: { from: FROM, to: [TO], subject, text, html, ...(emailRow ? { reply_to: emailRow.value } : {}) } };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false, error: 'Use POST.' }); }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') return res.status(400).json({ ok: false, error: 'Bad request.' });

  // spam guards: a hidden field people never fill in, and a form sent impossibly fast after the page loaded
  if (clean(body.website, 200)) return res.status(200).json({ ok: true });
  if (Number(body.elapsed) > 0 && Number(body.elapsed) < 1500) return res.status(200).json({ ok: true });

  const built = buildEmail(body);
  if (built.error) return res.status(400).json({ ok: false, error: built.error });

  const key = process.env.RESEND_API_KEY;
  if (!key) return res.status(500).json({ ok: false, error: 'Email is not set up yet.' });

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(built.email),
    });
    if (!r.ok) {
      console.error('Resend error', r.status, await r.text().catch(() => ''));
      return res.status(502).json({ ok: false, error: 'Could not send right now.' });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('Resend request failed', e);
    return res.status(502).json({ ok: false, error: 'Could not send right now.' });
  }
}
