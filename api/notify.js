// Finance emails. The dashboard calls this after someone asks for money (approvers are told), after an
// approver approves or rejects it (the requester is told, and finance when it is ready to pay), and after
// finance pays it (the requester gets the receipt). The caller proves who they are
// with their sign-in token; the request itself is read from the database, never trusted from the browser.
// Uses the same environment variables as api/enquiry.js: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY.

const FROM = 'Vernacular Finance <website@vernacularltd.com>';
const FINANCE_INBOX = (process.env.FINANCE_INBOX || 'cowries@vernacularltd.com').toLowerCase(); // told when a request is ready to pay, and copied on every payment
const MAX_ATTACH = 25 * 1024 * 1024; // keep emails well under Resend's 40 MB limit
const SITE = 'https://www.vernacularltd.com';
const PUBLISHABLE = process.env.SUPABASE_ANON_KEY || 'sb_publishable_85URjRMOoTt8iTxVO0NRPg_uAeoJ3C5';
const CUR = { NGN: '₦', USD: '$', GBP: '£', EUR: '€' };
const PAYEE = { vendor: 'Vendor', influencer: 'Influencer', other: 'Other', staff: 'Refund' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, c) => (CUR[c] || '') + Number(n).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ref = (r) => `R-${String(r.ref).padStart(4, '0')}`;
const name = (email) => email.split('@')[0].replace(/^./, (c) => c.toUpperCase());
const kind = (r) => (r.type === 'refund' ? 'Refund' : `${PAYEE[r.payee_type] || 'Other'} payment`);

function db() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const headers = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
  return {
    url,
    async get(path) {
      const r = await fetch(`${url}/rest/v1/${path}`, { headers });
      if (!r.ok) throw new Error(`Supabase ${r.status}`);
      return r.json();
    },
    // the files on a request (evidence or proof of payment), read from private storage, ready to attach
    async attachments(requestId, kind) {
      const files = await this.get(`request_files?request_id=eq.${requestId}&kind=eq.${kind}&select=name,path,size&order=created_at`);
      const out = [];
      let total = 0;
      for (const f of files) {
        if (total + (f.size || 0) > MAX_ATTACH) break;
        const r = await fetch(`${url}/storage/v1/object/finance/${f.path.split('/').map(encodeURIComponent).join('/')}`, { headers });
        if (!r.ok) { console.error('Attachment not read', f.path, r.status); continue; }
        const buf = Buffer.from(await r.arrayBuffer());
        total += buf.length;
        out.push({ filename: f.name, content: buf.toString('base64') });
      }
      return { out, missing: files.length - out.length };
    },
  };
}

async function signedInEmail(url, token) {
  if (!token) return null;
  const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: PUBLISHABLE, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  const email = (u.email || '').toLowerCase();
  return email && u.app_metadata?.provider === 'google' ? email : null;
}

function emailBody(r, headline, extra) {
  const link = `${SITE}/team?view=requests&id=${r.id}`;
  const rows = [
    ['Request', `${ref(r)} · ${kind(r)}`], ['Pay to', r.payee_name], ['Amount', money(r.amount, r.currency)], ['For', r.purpose],
    r.project && ['Project', r.project], r.needed_by && ['Needed by', r.needed_by], ['Asked by', r.requested_by], ...extra,
  ].filter(Boolean);
  const text = `${headline}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nOpen it: ${link}\n`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1b1b1a">
<p style="margin:0 0 16px;font-size:17px">${esc(headline)}</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:560px">
${rows.map(([k, v]) => `<tr><td style="padding:9px 16px 9px 0;vertical-align:top;color:#8e8a83;white-space:nowrap;border-top:1px solid #eee">${esc(k)}</td><td style="padding:9px 0;border-top:1px solid #eee;white-space:pre-wrap">${esc(v)}</td></tr>`).join('\n')}
</table>
<p style="margin:22px 0 0"><a href="${esc(link)}" style="display:inline-block;background:#1b1b1a;color:#f2eee4;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:14px">Open the request</a></p>
</div>`;
  return { text, html };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false }); }
  const store = db();
  if (!store || !process.env.RESEND_API_KEY) return res.status(503).json({ ok: false, error: 'Email is not set up.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const { event, id } = body || {};
  if (!['submitted', 'decided'].includes(event) || !/^[0-9a-f-]{36}$/i.test(id || '')) return res.status(400).json({ ok: false });

  const me = await signedInEmail(store.url, (req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!me) return res.status(401).json({ ok: false });
  // only people an admin has added to the team
  if (!(await store.get(`team_access?email=eq.${encodeURIComponent(me)}&select=email`).catch(() => [])).length) return res.status(401).json({ ok: false });

  try {
    const [r] = await store.get(`money_requests?id=eq.${id}&select=*`);
    if (!r) return res.status(404).json({ ok: false });
    const access = await store.get('finance_access?select=email,can_approve,can_pay');
    const approvers = access.filter((a) => a.can_approve).map((a) => a.email);
    const payers = access.filter((a) => a.can_pay).map((a) => a.email);

    const mails = []; // { to, cc, subject, headline, extra, attachments }
    if (event === 'submitted') {
      if (r.requested_by !== me || r.status !== 'pending') return res.status(403).json({ ok: false });
      // every approver except the person asking; finance hears about it once it is approved
      const files = await store.attachments(r.id, 'evidence');
      mails.push({
        to: approvers.filter((e) => e !== me),
        subject: `${kind(r)} request: ${money(r.amount, r.currency)} to ${r.payee_name}`,
        headline: `${name(me)} is asking for ${money(r.amount, r.currency)}. It needs approval.`,
        attachments: files.out,
        extra: [['Evidence', files.out.length ? `${files.out.length} file${files.out.length > 1 ? 's' : ''} attached` + (files.missing ? `, ${files.missing} more in the dashboard` : '') : files.missing ? 'In the dashboard' : 'None attached']],
      });
    } else {
      // approvers approve or reject; only finance marks paid
      const allowed = r.status === 'paid' ? payers.includes(me) : ['approved', 'rejected'].includes(r.status) && approvers.includes(me);
      if (!allowed) return res.status(403).json({ ok: false });
      const word = { approved: 'approved', rejected: 'not approved', paid: 'paid' }[r.status];
      const mail = {
        to: [r.requested_by], subject: `Your request ${ref(r)} was ${word}`,
        headline: `Your request for ${money(r.amount, r.currency)} to ${r.payee_name} was ${word}.`, extra: [],
      };
      if (r.review_note) mail.extra.push([r.status === 'rejected' ? 'Reason' : 'Note', r.review_note]);
      if (r.status === 'approved') mail.headline += ' Finance will pay it and send you the receipt.';
      if (r.status === 'paid') {
        if (r.payment_ref) mail.extra.push(['Transfer reference', r.payment_ref]);
        const files = await store.attachments(r.id, 'proof');
        mail.attachments = files.out;
        mail.extra.push(['Payment receipt', files.out.length ? 'Attached' + (files.missing ? `, ${files.missing} more in the dashboard` : '') : 'In the dashboard']);
        if (r.requested_by !== FINANCE_INBOX) mail.cc = [FINANCE_INBOX]; // so the finance inbox keeps a copy of every payment
        mail.headline = `Your request for ${money(r.amount, r.currency)} to ${r.payee_name} has been paid. The payment receipt is attached.`;
      }
      mails.push(mail);
      if (r.status === 'approved') {
        // tell finance it is ready to pay
        mails.push({
          to: [...new Set([FINANCE_INBOX, ...payers.filter((e) => e !== me)])],
          subject: `Ready to pay: ${money(r.amount, r.currency)} to ${r.payee_name} (${ref(r)})`,
          headline: `${name(me)} approved this request. Pay it, then upload the receipt and mark it paid in the dashboard.`,
          extra: [['Approved by', me], ...(r.review_note ? [['Note', r.review_note]] : [])],
        });
      }
    }

    let sent = 0;
    for (const m of mails) {
      if (!m.to.length) continue;
      const { text, html } = emailBody(r, m.headline, m.extra || []);
      const out = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: m.to, ...(m.cc?.length ? { cc: m.cc } : {}), subject: m.subject.slice(0, 150), text, html, reply_to: me, ...(m.attachments?.length ? { attachments: m.attachments } : {}) }),
      });
      if (!out.ok) throw new Error(`Resend ${out.status}: ${await out.text().catch(() => '')}`);
      sent += m.to.length;
    }
    return res.status(200).json({ ok: true, sent });
  } catch (e) {
    console.error('Finance email failed', e);
    return res.status(502).json({ ok: false });
  }
}
