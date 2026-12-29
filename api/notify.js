// Finance emails. The dashboard calls this after someone asks for money (their line manager is told, or the
// finance inbox if they are a line manager themselves), after the line manager approves it (the finance inbox
// is told) or rejects it, after an approver approves or rejects it (the requester is told, and finance when it
// is ready to pay), and after finance pays it (the requester gets the receipt). The caller proves who they are
// with their sign-in token; the request itself is read from the database, never trusted from the browser.
// Uses the same environment variables as api/enquiry.js: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY.

const FROM = 'Vernacular Finance <website@vernacularltd.com>';
const FINANCE_INBOX = (process.env.FINANCE_INBOX || 'cowries@vernacularltd.com').toLowerCase(); // gets every new request, is told when one is ready to pay, and is copied on every payment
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
        // only files in this request's own folder, whatever the row says
        const parts = String(f.path || '').split('/');
        if (parts.length < 2 || parts[0] !== String(requestId) || parts.some((x) => !x || x === '.' || x === '..')) { console.error('Attachment refused', requestId); continue; }
        const r = await fetch(`${url}/storage/v1/object/finance/${parts.map(encodeURIComponent).join('/')}`, { headers });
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
  // Google, or an email and password account whose address has been confirmed
  const ok = u.app_metadata?.provider === 'google' || (u.app_metadata?.provider === 'email' && u.email_confirmed_at);
  return email && ok ? email : null;
}

// brand colours (Vernacular brand guide): black and white lead, orange secondary, extended colours small
const C = {
  black: '#171715', white: '#FFFFFF', alabaster: '#F2EEE3', well: '#FAF8F3',
  orange: '#F75115', yellow: '#FDC319', green: '#07A11C', cyan: '#10D1EB', blue: '#025BE0',
  ink: '#45433F', mute: '#6E6B64', line: '#E6E2D8', red: '#C64111',
  step1: '#242320', step2: '#2C2B28', step3: '#353430',
};
const FONT = "'Outfit',Arial,Helvetica,sans-serif";
// what kind of email this is: a label, the square that marks it, and the primary CTA copy
const TAGS = {
  manager: ['Needs your approval', C.orange, 'Review & approve'],
  submitted: ['With finance', C.orange, 'Review & approve'],
  approved: ['Approved', C.blue, 'Open request'],
  ready: ['Ready to pay', C.yellow, 'Open to pay'],
  paid: ['Paid', C.green, 'Open request'],
  rejected: ['Not approved', null, 'Open request'],
  declined: ['Declined by finance', null, 'Open request'],
  reopened: ['Review again', C.orange, 'Review & approve'],
};
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Gmail's dark mode inverts background colours but not background images,
// so brand colours are painted twice: once as a colour, once as a flat gradient.
const fill = (c) => `background-color:${c};background-image:linear-gradient(${c},${c})`;

// Official 4-piece Vernacular STEP mark (exact 10:12:24:14 horizontal proportions from covers.js, scaled 1.5x to 90x72)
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

function progressBar(r, tag) {
  const hasManager = Boolean(r.line_manager);
  const steps = hasManager
    ? [{ id: 'manager', label: 'Line manager' }, { id: 'pending', label: 'Finance' }, { id: 'paid', label: 'Paid' }]
    : [{ id: 'pending', label: 'Finance' }, { id: 'paid', label: 'Paid' }];

  const states = steps.map((s, i) => {
    if (tag === 'paid' || r.status === 'paid') return { ...s, bar: C.green, text: C.black, weight: 600 };
    if (r.status === 'declined') return s.id === 'paid' ? { ...s, label: 'Not paid', bar: C.red, text: C.red, weight: 600 } : { ...s, bar: C.black, text: C.ink, weight: 500 };
    if (tag === 'rejected' || r.status === 'rejected') {
      const failedAt = hasManager && !r.manager_at ? 'manager' : 'pending';
      if (s.id === failedAt) return { ...s, bar: C.red, text: C.red, weight: 600 };
      if (failedAt === 'pending' && s.id === 'manager') return { ...s, bar: C.black, text: C.ink, weight: 500 };
      return { ...s, bar: C.line, text: C.mute, weight: 400 };
    }
    const activeIdx = (tag === 'manager' || r.status === 'manager') ? 0
      : (tag === 'approved' || tag === 'ready' || r.status === 'approved') ? (hasManager ? 2 : 1)
      : (hasManager ? 1 : 0);
    if (i < activeIdx) return { ...s, bar: C.black, text: C.ink, weight: 500 };
    if (i === activeIdx) return { ...s, bar: C.orange, text: C.black, weight: 600 };
    return { ...s, bar: C.line, text: C.mute, weight: 400 };
  });

  const pct = Math.floor(100 / states.length);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:20px">
    <tr>${states.map((s, i) => `<td width="${pct}%" style="padding:0 ${i < states.length - 1 ? '8px' : '0'} 0 0;vertical-align:top">
      <div style="height:3px;border-radius:2px;${fill(s.bar)};font-size:0;line-height:0">&nbsp;</div>
      <div style="margin-top:6px;font-size:12px;line-height:16px;font-weight:${s.weight};color:${s.text}">${esc(s.label)}</div>
    </td>`).join('')}</tr>
  </table>`;
}

export function emailBody(r, headline, extra, tag) {
  const link = `${SITE}/team?view=requests&id=${r.id}`;
  const accts = Array.isArray(r.accounts) && r.accounts.length
    ? r.accounts
    : (r.bank_name || r.account_number ? [{ bank_name: r.bank_name, account_name: r.account_name, account_number: r.account_number, amount: r.amount }] : []);

  const textAccts = accts.map((a, i) => [
    accts.length > 1 ? `Account ${i + 1}` : 'Pay to account',
    `${a.account_name || ''}${a.bank_name ? `, ${a.bank_name}` : ''}${a.account_number ? ` · ${a.account_number}` : ''}${accts.length > 1 ? ` (${money(a.amount, r.currency)})` : ''}`,
  ]);
  const detailRows = [
    [r.type === 'refund' ? 'What they paid for' : 'What it is for', r.purpose],
    r.project && ['Project', r.project],
    r.needed_by && ['Needed by', day(r.needed_by)],
    ['Asked by', r.requested_by],
    ...extra,
  ].filter(Boolean);
  const textRows = [['Request', `${ref(r)} · ${kind(r)}`], ['Pay to', r.payee_name], ...textAccts, ...detailRows];
  const text = `${headline}\n\nAmount: ${money(r.amount, r.currency)}\n${textRows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nOpen it: ${link}\n`;

  const [label, colour, ctaLabel] = TAGS[tag] || TAGS.submitted;
  const square = colour
    ? `<span style="display:inline-block;width:8px;height:8px;${fill(colour)};vertical-align:middle;margin-right:8px"></span>`
    : `<span style="display:inline-block;width:8px;height:8px;border:1.5px solid ${C.red};box-sizing:border-box;vertical-align:middle;margin-right:8px"></span>`;

  const payoutsHtml = accts.length ? `
<tr><td style="padding:20px 28px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.well};border:1px solid ${C.line};border-radius:6px">
    <tr><td style="padding:12px 16px 8px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
        <td style="font-size:12px;line-height:16px;font-weight:600;color:${C.mute}">${accts.length > 1 ? 'Payout accounts' : 'Payout account'}</td>
        ${accts.length > 1 ? `<td align="right" style="font-size:12px;line-height:16px;color:${C.mute}">${accts.length} splits</td>` : ''}
      </tr></table>
    </td></tr>
    ${accts.map((a, i) => `<tr><td style="padding:10px 16px 12px;${i > 0 ? `border-top:1px solid ${C.line}` : ''}">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
        <td style="vertical-align:top;padding-right:12px">
          <div style="font-size:14px;line-height:20px;font-weight:600;color:${C.black}">${esc(a.account_name || r.payee_name)}</div>
          <div style="margin-top:2px;font-size:13px;line-height:18px;color:${C.ink}">${esc(a.bank_name || '')}${a.account_number ? ` &middot; <strong style="color:${C.black};font-weight:600">${esc(a.account_number)}</strong>` : ''}</div>
        </td>
        ${accts.length > 1 ? `<td align="right" style="vertical-align:top;white-space:nowrap;font-size:14px;line-height:20px;font-weight:700;color:${C.black}">${esc(money(a.amount, r.currency))}</td>` : ''}
      </tr></table>
    </td></tr>`).join('')}
  </table>
</td></tr>` : '';

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
u + .body .gm-screen{background:#000;mix-blend-mode:screen}
u + .body .gm-diff{background:#000;mix-blend-mode:difference}
</style></head>
<body class="body" style="margin:0;padding:0;background:${C.alabaster}">
<div style="display:none;max-height:0;overflow:hidden">${esc(money(r.amount, r.currency))} to ${esc(r.payee_name)} — ${esc(headline)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}">
<tr><td align="center" style="padding:28px 10px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};border:1px solid ${C.line};border-radius:8px;overflow:hidden;font-family:${FONT};color:${C.black}">

<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
    <td style="padding:24px 20px 24px 28px;vertical-align:bottom">
      <img src="${SITE}/img/wordmark.png" width="166" height="40" alt="Vernacular" style="display:block;width:166px;height:40px;border:0">
      <div class="gm-screen" style="margin-top:8px"><div class="gm-diff" style="font-size:13px;line-height:18px;color:#A8A49B;font-family:${FONT}">Finance &middot; ${esc(ref(r))}</div></div>
    </td>
    <td align="right" style="padding:0;vertical-align:bottom">${stepMark()}</td>
  </tr></table>
</td></tr>

<tr><td style="padding:28px 28px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
    <td style="font-size:13px;line-height:18px;font-weight:600;color:${C.black}">${square}${esc(label)}</td>
    <td align="right" style="font-size:12.5px;line-height:18px;color:${C.mute};white-space:nowrap">${esc(kind(r))}</td>
  </tr></table>
  <div style="margin-top:14px;font-size:40px;line-height:44px;font-weight:700;letter-spacing:-1.2px;color:${C.black}">${esc(money(r.amount, r.currency))}</div>
  <div style="margin-top:6px;font-size:16px;line-height:22px;color:${C.ink}">to <strong style="font-weight:600;color:${C.black}">${esc(r.payee_name)}</strong></div>
  ${progressBar(r, tag)}
  <p style="margin:20px 0 0;font-size:15px;line-height:23px;color:${C.black}">${esc(headline)}</p>
</td></tr>
${payoutsHtml}
<tr><td style="padding:20px 28px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-top:1.5px solid ${C.black}">
  ${detailRows.map(([k, v]) => `<tr>
    <td style="padding:11px 16px 11px 0;border-bottom:1px solid ${C.line};vertical-align:top;width:34%;font-size:13.5px;line-height:20px;color:${C.mute}">${esc(k)}</td>
    <td style="padding:11px 0;border-bottom:1px solid ${C.line};vertical-align:top;font-size:13.5px;line-height:20px;color:${C.black};white-space:pre-wrap;word-break:break-word">${esc(v)}</td></tr>`).join('')}
  </table>
</td></tr>

<tr><td style="padding:26px 28px 32px">
  <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
    <td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:5px"><a href="${esc(link)}" style="${fill(C.orange)};border-radius:5px;display:inline-block;padding:13px 22px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none"><span class="gm-screen"><span class="gm-diff" style="color:${C.white}">${esc(ctaLabel)}</span></span></a></td>
  </tr></table>
</td></tr>

<tr><td style="background:${C.well};padding:16px 28px;border-top:1px solid ${C.line}">
  <div style="font-size:12px;line-height:18px;color:${C.mute}">Sent by Vernacular Team &middot; Reply to this email to reach the person who sent it.</div>
</td></tr>

</table>
</td></tr></table>
</body></html>`;
  return { text, html };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false }); }
  const store = db();
  if (!store || !process.env.RESEND_API_KEY) return res.status(503).json({ ok: false, error: 'Email is not set up.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const { event, id } = body || {};
  if (!['submitted', 'decided', 'reopened'].includes(event) || !/^[0-9a-f-]{36}$/i.test(id || '')) return res.status(400).json({ ok: false });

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
    // the request, with its evidence attached, for whoever has to approve it next
    const forApproval = async (to, subject, headline, tag, extra = []) => {
      const files = await store.attachments(r.id, 'evidence');
      mails.push({
        to, subject, headline, tag, attachments: files.out,
        extra: [...extra, ['Evidence', files.out.length ? `${files.out.length} file${files.out.length > 1 ? 's' : ''} attached` + (files.missing ? `, ${files.missing} more in the dashboard` : '') : files.missing ? 'In the dashboard' : 'None attached']],
      });
    };
    const toFinance = (headline, extra) => forApproval([FINANCE_INBOX], `Payment request: ${money(r.amount, r.currency)} to ${r.payee_name} (${kind(r)})`, headline, 'submitted', extra);

    if (event === 'reopened') {
      // the requester answered a rejection and sent it back: tell whoever rejected it, with their answer
      if (r.requested_by !== me || !r.reopened_at || !r.reopened_from || !['manager', 'pending'].includes(r.status)) return res.status(403).json({ ok: false });
      const [answer] = await store.get(`request_notes?request_id=eq.${r.id}&kind=eq.note&author=eq.${encodeURIComponent(me)}&select=body&order=created_at.desc&limit=1`);
      await forApproval([r.reopened_from], `Review again: ${name(me)}'s payment request ${ref(r)}, ${money(r.amount, r.currency)} to ${r.payee_name}`,
        `You rejected this request. ${name(me)} has answered and asked you to review it again. Approve or reject it in the dashboard.`, 'reopened',
        answer ? [[`${name(me)}'s answer`, answer.body]] : []);
    } else if (event === 'submitted') {
      if (r.requested_by !== me || !['manager', 'pending'].includes(r.status)) return res.status(403).json({ ok: false });
      if (r.status === 'manager') {
        // their line manager approves it first
        await forApproval([r.line_manager], `Approval needed: ${name(me)}'s payment request, ${money(r.amount, r.currency)} to ${r.payee_name}`,
          `${name(me)} has requested ${money(r.amount, r.currency)} and named you as their line manager. Approve it to send it to finance.`, 'manager');
      } else {
        // a line manager's own request: the finance inbox, whoever runs it lets the approvers know
        await toFinance(`${name(me)} has requested ${money(r.amount, r.currency)}. It needs approval.`);
      }
    } else if (r.status === 'pending') {
      // the line manager approved it: now finance
      if (r.line_manager !== me || !r.manager_at) return res.status(403).json({ ok: false });
      await toFinance(`${name(r.requested_by)} has requested ${money(r.amount, r.currency)}. Their line manager, ${name(me)}, approved it. It needs finance approval.`,
        [['Line manager', `${me}${r.manager_note ? `: ${r.manager_note}` : ''}`]]);
    } else if (r.status === 'declined') {
      // finance won't pay an approved request: tell the person who asked and whoever approved it
      if (r.declined_by !== me || !payers.includes(me)) return res.status(403).json({ ok: false });
      const amount = money(r.amount, r.currency);
      const extra = [['Reason', r.decline_note], ...(r.reviewed_by ? [['Approved by', r.reviewed_by]] : []), ['Declined by', me]];
      if (r.requested_by !== me) mails.push({ to: [r.requested_by], subject: `Your payment request ${ref(r)} won't be paid`, tag: 'declined', extra,
        headline: `Your request for ${amount} to ${r.payee_name} was approved, but finance has declined to pay it. If you still need it, reply to this email or send a new request.` });
      if (r.reviewed_by && r.reviewed_by !== me && r.reviewed_by !== r.requested_by) mails.push({ to: [r.reviewed_by], subject: `Finance declined a request you approved: ${ref(r)}, ${amount} to ${r.payee_name}`, tag: 'declined', extra,
        headline: `You approved ${name(r.requested_by)}'s request for ${amount} to ${r.payee_name}. Finance has declined to pay it.` });
    } else {
      // line managers and approvers reject, approvers approve; only finance marks paid
      const allowed = r.status === 'paid' ? payers.includes(me)
        : r.status === 'approved' ? approvers.includes(me)
        : r.status === 'rejected' && r.reviewed_by === me && (approvers.includes(me) || r.line_manager === me);
      if (!allowed) return res.status(403).json({ ok: false });
      const word = { approved: 'approved', rejected: 'not approved', paid: 'paid' }[r.status];
      const mail = {
        to: [r.requested_by], subject: `Your payment request ${ref(r)} was ${word}`,
        headline: `Your payment request for ${money(r.amount, r.currency)} to ${r.payee_name} was ${word}.`, extra: [], tag: r.status,
      };
      if (r.review_note) mail.extra.push([r.status === 'rejected' ? 'Reason' : 'Note', r.review_note]);
      if (r.status === 'approved') mail.headline += ' Finance will pay it and send you the receipt.';
      if (r.status === 'paid') {
        if (r.payment_ref) mail.extra.push(['Transfer reference', r.payment_ref]);
        const files = await store.attachments(r.id, 'proof');
        mail.attachments = files.out;
        mail.extra.push(['Payment receipt', files.out.length ? 'Attached' + (files.missing ? `, ${files.missing} more in the dashboard` : '') : 'In the dashboard']);
        if (r.requested_by !== FINANCE_INBOX) mail.cc = [FINANCE_INBOX]; // so the finance inbox keeps a copy of every payment
        mail.headline = `Your payment request for ${money(r.amount, r.currency)} to ${r.payee_name} has been paid. The payment receipt is attached.`;
      }
      mails.push(mail);
      if (r.status === 'approved') {
        // tell finance it is ready to pay
        mails.push({
          to: [...new Set([FINANCE_INBOX, ...payers.filter((e) => e !== me)])],
          subject: `Ready to pay: ${money(r.amount, r.currency)} to ${r.payee_name} (${ref(r)})`,
          headline: `${name(me)} approved this request. Pay it, then upload the receipt and mark it paid in the dashboard.`, tag: 'ready',
          extra: [['Approved by', me], ...(r.review_note ? [['Note', r.review_note]] : [])],
        });
      }
    }

    let sent = 0;
    for (const m of mails) {
      if (!m.to.length) continue;
      const { text, html } = emailBody(r, m.headline, m.extra || [], m.tag);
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
