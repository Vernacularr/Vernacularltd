// The team workspace's server side: alerts on phones and computers, the email after 30 minutes, and the
// connection details a Holler needs. Two kinds of caller:
//   * the database (supabase/workspace.sql), which proves itself with the key it keeps in ws_secrets
//   * someone signed in to /team, who only gets connection details for calls
// Uses the same environment variables as api/notify.js: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY.
// Optional, so calls also connect on strict mobile networks: CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_TOKEN.
import { timingSafeEqual } from 'node:crypto';
import * as webpush from 'web-push'; // version 4 has no default export

const FROM = 'Vernacular Workspace <website@vernacularltd.com>';
const SITE = 'https://www.vernacularltd.com';
const PUBLISHABLE = process.env.SUPABASE_ANON_KEY || 'sb_publishable_85URjRMOoTt8iTxVO0NRPg_uAeoJ3C5';
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const first = (name) => String(name || '').split(' ')[0];
const linkTo = (g, m) => `${SITE}/team?view=workspace&g=${g}${m ? `&m=${m}` : ''}`;

function db() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const headers = { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
  const go = async (path, init = {}) => {
    const r = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...headers, ...init.headers } });
    if (!r.ok) throw new Error(`Supabase ${r.status} on ${path.split('?')[0]}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  return {
    url,
    get: (path) => go(path),
    rpc: (fn, args = {}) => go(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) }),
    add: (table, rows) => go(table, { method: 'POST', body: JSON.stringify(rows), headers: { Prefer: 'resolution=ignore-duplicates' } }),
    drop: (path) => go(path, { method: 'DELETE' }),
  };
}
async function secrets(d) { return Object.fromEntries((await d.get('ws_secrets?select=key,value')).map((r) => [r.key, r.value])); }
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length > 20 && x.length === y.length && timingSafeEqual(x, y); };

// The signing keys phones need are made once, here, and kept in the locked ws_secrets table.
async function setup(d, s) {
  if (s.vapid_public && s.vapid_private) return s;
  const k = webpush.generateVAPIDKeys();
  await d.add('ws_secrets', [{ key: 'vapid', value: JSON.stringify(k) }]);
  // if two calls raced, both use the pair that was saved first
  const saved = JSON.parse((await d.get('ws_secrets?key=eq.vapid&select=value'))[0].value);
  await d.add('ws_secrets', [{ key: 'vapid_private', value: saved.privateKey }, { key: 'vapid_public', value: saved.publicKey }]);
  return secrets(d);
}

// 'high': phones hold back anything less until they are next picked up
async function push(d, s, devices, note) {
  if (!devices?.length) return 0;
  const k = await setup(d, s);
  const opt = { vapidDetails: { subject: SITE, publicKey: k.vapid_public, privateKey: k.vapid_private }, TTL: note.ring ? 45 : 14400, urgency: 'high', timeout: 8000 };
  const body = JSON.stringify(note);
  const sent = await Promise.all(devices.map((v) => webpush.sendNotification({ endpoint: v.endpoint, keys: v.keys }, body, opt).then(() => 1, async (e) => {
    // 404 and 410: the person removed the app or turned alerts off on that device
    if (e.statusCode === 404 || e.statusCode === 410) await d.drop(`ws_push?endpoint=eq.${encodeURIComponent(v.endpoint)}`).catch(() => {});
    else console.error('Alert not sent', e.statusCode || e.message);
    return 0;
  })));
  return sent.reduce((a, b) => a + b, 0);
}
const said = (m) => m.text || (m.files > 1 ? `Sent ${m.files} files` : 'Sent a file');

// brand colours and the stepped squares, as in the finance emails
const C = { black: '#171715', white: '#FFFFFF', alabaster: '#F2EEE3', orange: '#F75115', yellow: '#FDC319', green: '#07A11C', cyan: '#12D1EB', ink: '#45433F', mute: '#6E6B64', line: '#E4E0D5', red: '#C64111' };
const FONT = "'Outfit',Arial,Helvetica,sans-serif";
const fill = (c) => `background-color:${c};background-image:linear-gradient(${c},${c})`;
const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' }).replace(/\s?[ap]m/i, (x) => x.trim().toLowerCase());
const place = (m) => (m.kind === 'dm' ? 'to you' : `in ${m.group}`);

export function mailBody(to) {
  const urgent = to.list.filter((m) => m.urgent).length, n = to.list.length;
  const headline = urgent ? `${urgent > 1 ? `${urgent} urgent messages` : 'An urgent message'} for you` : n > 1 ? `${n} messages for you` : `A message from ${first(to.list[0].from)}`;
  const shown = to.list.slice(0, 12);
  const text = `${headline}\n\n${shown.map((m) => `${m.urgent ? 'URGENT. ' : ''}${m.from} ${place(m)}, ${time(m.at)}\n${said(m)}\n${linkTo(m.g, m.id)}`).join('\n\n')}${n > shown.length ? `\n\nAnd ${n - shown.length} more.` : ''}\n\nYou were marked out, so this came by email after 30 minutes.\n`;
  const step = [[null, null, null, C.cyan], [null, null, C.green, null], [null, C.yellow, null, null], [C.orange, null, null, null]];
  const squares = `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${step.map((r) => `<tr>${r.map((c) => `<td width="16" height="16" style="width:16px;height:16px;padding:0;font-size:0;line-height:0;${c ? fill(c) : ''}">&nbsp;</td>`).join('')}</tr>`).join('')}</table>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.alabaster}"><div style="display:none;max-height:0;overflow:hidden">${esc(said(shown[0]))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};font-family:${FONT};color:${C.black}">
<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="padding:28px 24px;vertical-align:bottom"><img src="${SITE}/img/wordmark.png" width="167" height="40" alt="Vernacular" style="display:block;width:167px;height:auto;border:0"></td>
<td align="right" style="padding:0;vertical-align:bottom">${squares}</td></tr></table></td></tr>
<tr><td style="padding:32px 24px 12px"><div style="font-size:30px;line-height:34px;font-weight:700;letter-spacing:-.6px">${esc(headline)}</div></td></tr>
${shown.map((m) => `<tr><td style="padding:0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td style="padding:16px 0;border-top:1px solid ${C.line}">
<div style="font-size:14px;line-height:20px;color:${C.mute}">${m.urgent ? `<span style="display:inline-block;width:10px;height:10px;${fill(C.orange)};vertical-align:middle;margin-right:6px"></span><b style="color:${C.red}">Urgent</b> ` : ''}<b style="color:${C.black}">${esc(m.from)}</b> ${esc(place(m))}, ${time(m.at)}</div>
<div style="margin-top:4px;font-size:16px;line-height:24px;white-space:pre-wrap;word-break:break-word"><a href="${esc(linkTo(m.g, m.id))}" style="color:${C.black};text-decoration:none">${esc(said(m))}</a></div></td></tr></table></td></tr>`).join('')}
${n > shown.length ? `<tr><td style="padding:12px 24px;font-size:15px;color:${C.ink}">And ${n - shown.length} more.</td></tr>` : ''}
<tr><td style="padding:20px 24px 12px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.black}" style="${fill(C.black)};border-radius:4px"><a href="${esc(n > 1 ? `${SITE}/team?view=workspace` : linkTo(shown[0].g, shown[0].id))}" style="display:inline-block;padding:14px 22px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none">${n > 1 ? 'Open the workspace' : 'Open and reply'}</a></td></tr></table></td></tr>
<tr><td style="padding:8px 24px 32px;font-size:13px;line-height:19px;color:${C.mute}">You were marked out, so this came by email after 30 minutes. Replies to this email are not seen by anyone.</td></tr>
</table></td></tr></table></body></html>`;
  const subject = n === 1 ? `${urgent ? 'Urgent: ' : ''}${to.list[0].from} ${place(to.list[0])}` : headline;
  return { subject, text, html };
}

async function mail(d) {
  const all = await d.rpc('ws_job_mail');
  for (const to of all || []) {
    const m = mailBody(to);
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to.to], ...m }) }).catch((e) => ({ ok: false, status: e.message }));
    if (!r.ok) { console.error('Email not sent', r.status); await d.rpc('ws_job_mail_failed', { p_email: to.to, p_ids: to.list.map((x) => x.id) }).catch(() => {}); }
  }
  return all?.length || 0;
}

async function job(d, s, b) {
  if (b.job === 'setup') { await setup(d, s); return 0; }
  if (b.job === 'mail') return mail(d);
  if (b.job === 'message') {
    const m = await d.rpc('ws_job_message', { p_id: b.id });
    if (!m) return 0;
    return push(d, s, m.to, { title: m.kind === 'dm' ? m.from : `${m.urgent ? 'Urgent: ' : ''}${first(m.from)} in ${m.group}`, body: said(m), url: linkTo(m.g, m.id), tag: m.kind === 'dm' ? m.g : m.id, urgent: m.urgent });
  }
  if (['added', 'ring', 'reach'].includes(b.job)) {
    const x = await d.rpc('ws_job_devices', { p_group: b.group, p_to: b.to, p_by: b.by });
    if (!x) return 0;
    const who = first(x.from);
    const note = {
      added: { title: x.group, body: `${who} added you. Open it to choose your role.` },
      ring: { title: `${who} is hollering`, body: x.kind === 'dm' ? 'Tap to join' : `Join the Holler in ${x.group}`, ring: true },
      reach: { title: `${who} is trying to reach you`, body: 'No answer for 15 minutes. Tap to say you are here, or when you will be back.' },
    }[b.job];
    return push(d, s, x.to, { ...note, url: linkTo(x.g), tag: `${b.job}-${x.g}` });
  }
  return null;
}

// Connection details for a call. Without the Cloudflare keys, calls still work on most Wi-Fi and home networks.
async function ice(d, token) {
  if (!token) return null;
  const r = await fetch(`${d.url}/rest/v1/rpc/ws_beat`, { method: 'POST', headers: { apikey: PUBLISHABLE, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) return null; // the database decides who is on the team
  const id = process.env.CLOUDFLARE_TURN_KEY_ID, key = process.env.CLOUDFLARE_TURN_TOKEN;
  if (!id || !key) return STUN;
  try {
    const t = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 14400 }) });
    if (!t.ok) throw new Error(t.status);
    const { iceServers } = await t.json();
    // browsers refuse port 53 and wait on it, so those addresses are left out
    return [iceServers].flat().map((x) => ({ ...x, urls: [x.urls].flat().filter((y) => !/:53(\?|$)/.test(y)) })).filter((x) => x.urls.length);
  } catch (e) { console.error('TURN', e.message); return STUN; }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const d = db();
  if (!d) return res.status(503).json({ error: 'Not set up' });
  const b = req.body || {};
  try {
    if (b.action === 'ice') {
      const servers = await ice(d, (req.headers.authorization || '').replace(/^Bearer /, ''));
      return servers ? res.status(200).json({ iceServers: servers }) : res.status(401).json({ error: 'Sign in first' });
    }
    const s = await secrets(d);
    if (!same(req.headers['x-workspace-key'], s.job_key)) return res.status(401).json({ error: 'Not allowed' });
    const done = await job(d, s, b);
    return done === null ? res.status(400).json({ error: 'Unknown job' }) : res.status(200).json({ ok: true, done });
  } catch (e) {
    console.error('Workspace', b.job || b.action, e.message);
    return res.status(500).json({ error: 'That did not work' });
  }
}
