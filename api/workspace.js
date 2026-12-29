// The team workspace's server side: alerts on phones and computers, the email after 30 minutes, and the
// connection details a Holler needs. Two kinds of caller:
//   * the database (supabase/workspace.sql), which proves itself with the key it keeps in ws_secrets
//   * someone signed in to /team, who only gets connection details for calls
// Uses the same environment variables as api/notify.js: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY.
// Optional, so calls also connect on strict mobile networks: CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_TOKEN.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import dns from 'node:dns';
import { BlockList } from 'node:net';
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
  const sent = await Promise.all(devices.map((v) => publicAddress(v.endpoint).then((safe) => { if (!safe) throw new Error('Not a public address'); return webpush.sendNotification({ endpoint: v.endpoint, keys: v.keys }, body, opt); }).then(() => 1, async (e) => {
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

const stepMark = () => {
  const step = [
    [null, null, null, C.orange],
    [null, null, '#373631', null],
    [null, '#2D2C28', null, null],
    ['#242320', null, null, null],
  ];
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${step.map((r) => `<tr>${r.map((c) => `<td width="15" height="12" style="width:15px;height:12px;padding:0;font-size:0;line-height:0;${c ? fill(c) : ''}">&nbsp;</td>`).join('')}</tr>`).join('')}</table>`;
};

export function mailBody(to) {
  const urgent = to.list.filter((m) => m.urgent).length, n = to.list.length;
  const headline = urgent ? `${urgent > 1 ? `${urgent} urgent messages` : 'An urgent message'} for you` : n > 1 ? `${n} messages for you` : `A message from ${first(to.list[0].from)}`;
  const shown = to.list.slice(0, 12);
  const text = `${headline}\n\n${shown.map((m) => `${m.urgent ? 'URGENT. ' : ''}${m.from} ${place(m)}, ${time(m.at)}\n${said(m)}\n${linkTo(m.g, m.id)}`).join('\n\n')}${n > shown.length ? `\n\nAnd ${n - shown.length} more.` : ''}\n\nYou were marked out, so this came by email after 30 minutes.\n`;
  const squares = stepMark();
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
<tr><td style="padding:20px 24px 12px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:4px"><a href="${esc(n > 1 ? `${SITE}/team?view=workspace` : linkTo(shown[0].g, shown[0].id))}" style="display:inline-block;padding:14px 22px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none">${n > 1 ? 'Open the workspace' : 'Open and reply'}</a></td></tr></table></td></tr>
<tr><td style="padding:8px 24px 32px;font-size:13px;line-height:19px;color:${C.mute}">You were marked out, so this came by email after 30 minutes. Replies to this email are not seen by anyone.</td></tr>
</table></td></tr></table></body></html>`;
  const subject = n === 1 ? `${urgent ? 'Urgent: ' : ''}${to.list[0].from} ${place(to.list[0])}` : headline;
  return { subject, text, html };
}

export function hollerMailBody(item) {
  const who = first(item.from);
  const dm = item.kind === 'dm';
  const headline = dm ? `${who} is hollering for you` : `${who} is hollering in ${item.group}`;
  const detail = dm
    ? `${item.from} started a direct Holler at ${time(item.at)} and is still waiting for you to join.`
    : `${item.from} called you into the Holler in ${item.group} at ${time(item.at)} and is still on the line.`;
  const url = linkTo(item.g);
  const text = `${headline}\n\n${detail}\n\nJoin the Holler:\n${url}\n\nYou received this email because you hadn’t joined after 2 minutes.\n`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.alabaster}"><div style="display:none;max-height:0;overflow:hidden">${esc(detail)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};font-family:${FONT};color:${C.black}">
<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="padding:28px 24px;vertical-align:bottom"><img src="${SITE}/img/wordmark.png" width="167" height="40" alt="Vernacular" style="display:block;width:167px;height:auto;border:0"></td>
<td align="right" style="padding:0;vertical-align:bottom">${stepMark()}</td></tr></table></td></tr>
<tr><td style="padding:32px 24px 10px">
<div style="font-size:13px;line-height:18px;font-weight:600;color:${C.orange}"><span style="display:inline-block;width:8px;height:8px;${fill(C.orange)};vertical-align:middle;margin-right:7px"></span>Live Holler</div>
<div style="margin-top:8px;font-size:30px;line-height:34px;font-weight:700;letter-spacing:-.6px;color:${C.black}">${esc(headline)}</div></td></tr>
<tr><td style="padding:4px 24px 20px;font-size:16px;line-height:24px;color:${C.ink}">${esc(detail)}</td></tr>
<tr><td style="padding:4px 24px 16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:4px"><a href="${esc(url)}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none">Join the Holler</a></td></tr></table></td></tr>
<tr><td style="padding:8px 24px 32px;font-size:13px;line-height:19px;color:${C.mute}">Sent automatically because you hadn’t joined after 2 minutes. Replies to this email are not seen by anyone.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: headline, text, html };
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

async function hollerMail(d) {
  const all = await d.rpc('ws_job_holler_mail');
  const failed = [];
  for (const item of all || []) {
    const m = hollerMailBody(item);
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [item.to], ...m }) }).catch((e) => ({ ok: false, status: e.message }));
    if (!r.ok) { console.error('Holler email not sent', r.status); failed.push(item.id); }
  }
  if (failed.length) await d.rpc('ws_job_holler_mail_failed', { p_ids: failed }).catch(() => {});
  return all?.length || 0;
}

export function reminderMailBody(item) {
  const isMsg = item.kind === 'message';
  const isNote = item.kind === 'note';
  const isComment = item.kind === 'comment';
  const badge = isMsg ? 'Message reminder' : isNote ? 'Workspace reminder' : isComment ? 'Task reminder' : 'Deadline reminder';
  const placeLabel = isMsg ? (item.group || 'Direct message') : isNote ? (item.label || 'Workspace') : (item.project || 'Personal');
  const headline = isMsg ? `Reminder in ${placeLabel}` : `Reminder: ${item.title}`;
  const dueLine = !isMsg && !isNote && item.due ? `${item.due}${item.due_time ? ` at ${item.due_time} WAT` : ''}` : null;
  const detail = isMsg || isNote
    ? (item.note || item.title || 'Scheduled reminder')
    : isComment && item.note ? item.note : `${item.label || 'Scheduled reminder'}${dueLine ? ` · Due ${dueLine}` : ''}`;
  const url = isMsg
    ? linkTo(item.g, item.m)
    : isNote
      ? mentionUrl({ type: item.target_type, target: item.target_id, g: item.g })
      : `${SITE}/team?view=workspace&v=office&t=${item.task}`;
  const cta = isMsg ? 'Open message' : isNote ? 'Open in Workspace' : 'Open task';
  const headingText = isMsg ? placeLabel : item.title;
  const text = `${headline}\n${placeLabel}\n\n${detail}\n\n${cta}:\n${url}\n`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.alabaster}"><div style="display:none;max-height:0;overflow:hidden">${esc(detail)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};font-family:${FONT};color:${C.black}">
<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="padding:28px 24px;vertical-align:bottom"><img src="${SITE}/img/wordmark.png" width="167" height="40" alt="Vernacular" style="display:block;width:167px;height:auto;border:0"></td>
<td align="right" style="padding:0;vertical-align:bottom">${stepMark()}</td></tr></table></td></tr>
<tr><td style="padding:32px 24px 10px">
<div style="font-size:13px;line-height:18px;font-weight:600;color:${C.orange}"><span style="display:inline-block;width:8px;height:8px;${fill(C.orange)};vertical-align:middle;margin-right:7px"></span>${esc(badge)} · ${esc(placeLabel)}</div>
<div style="margin-top:8px;font-size:28px;line-height:33px;font-weight:700;letter-spacing:-.5px;color:${C.black}">${esc(headingText)}</div></td></tr>
<tr><td style="padding:6px 24px 20px;font-size:16px;line-height:24px;color:${C.ink};white-space:pre-wrap;word-break:break-word">${isMsg ? `<div style="padding:14px 16px;background:${C.alabaster};border-left:3px solid ${C.orange};border-radius:4px;color:${C.black}">${esc(detail)}</div>` : esc(detail)}</td></tr>
<tr><td style="padding:4px 24px 16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:4px"><a href="${esc(url)}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none">${cta}</a></td></tr></table></td></tr>
<tr><td style="padding:8px 24px 32px;font-size:13px;line-height:19px;color:${C.mute}">Sent by Vernacular Workspace because ${item.from ? `${esc(item.from)} scheduled a reminder` : 'a reminder was scheduled'} for ${esc(item.label || 'now')}. Replies to this email are not seen by anyone.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: headline, text, html };
}

export function taskCommentMailBody({ from, title, text: commentText, id }) {
  const headline = `${first(from)} commented on "${title}"`;
  const url = `${SITE}/team?view=workspace&v=office&t=${id}`;
  const text = `${headline}\n\n${commentText}\n\nOpen and reply:\n${url}\n`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.alabaster}"><div style="display:none;max-height:0;overflow:hidden">${esc(commentText)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};font-family:${FONT};color:${C.black}">
<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="padding:28px 24px;vertical-align:bottom"><img src="${SITE}/img/wordmark.png" width="167" height="40" alt="Vernacular" style="display:block;width:167px;height:auto;border:0"></td>
<td align="right" style="padding:0;vertical-align:bottom">${stepMark()}</td></tr></table></td></tr>
<tr><td style="padding:32px 24px 10px">
<div style="font-size:13px;line-height:18px;font-weight:600;color:${C.orange}"><span style="display:inline-block;width:8px;height:8px;${fill(C.orange)};vertical-align:middle;margin-right:7px"></span>Task comment</div>
<div style="margin-top:8px;font-size:26px;line-height:31px;font-weight:700;letter-spacing:-.5px;color:${C.black}">${esc(title)}</div></td></tr>
<tr><td style="padding:6px 24px 20px"><div style="padding:14px 16px;background:${C.alabaster};border-radius:4px;font-size:15px;line-height:22px;color:${C.black};white-space:pre-wrap;word-break:break-word"><b>${esc(from)}</b><br>${esc(commentText)}</div></td></tr>
<tr><td style="padding:4px 24px 16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:4px"><a href="${esc(url)}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none">Reply in Workspace</a></td></tr></table></td></tr>
<tr><td style="padding:8px 24px 32px;font-size:13px;line-height:19px;color:${C.mute}">Replies to this email are not seen by anyone. Click above to respond directly on the task.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: headline, text, html };
}

async function reminderMail(d, s) {
  const all = await d.rpc('ws_job_reminder_mail');
  const failed = [];
  for (const item of all || []) {
    if (item.devices?.length) {
      const isMsg = item.kind === 'message';
      await push(d, s, item.devices, {
        title: isMsg ? `Reminder in ${item.group || 'Chat'}` : `Reminder: ${item.title}`,
        body: isMsg ? (item.note || item.title || 'Scheduled message reminder') : (item.kind === 'comment' && item.note ? item.note : (item.label || 'Scheduled task reminder')),
        url: isMsg ? linkTo(item.g, item.m) : `${SITE}/team?view=workspace&v=office&t=${item.task}`,
        tag: `rem-${item.id}`,
      }).catch(() => {});
    }
    if (process.env.RESEND_API_KEY) {
      const m = reminderMailBody(item);
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [item.to], ...m }) }).catch((e) => ({ ok: false, status: e.message }));
      if (!r.ok) { console.error('Reminder email not sent', r.status); failed.push(item.id); }
    }
  }
  if (failed.length) await d.rpc('ws_job_reminder_mail_failed', { p_ids: failed }).catch(() => {});
  return all?.length || 0;
}

export function accessRequestMailBody(item) {
  const who = first(item.from);
  const headline = `${who} requested access to ${item.label}`;
  const url = `${SITE}/team?view=workspace&v=hq`;
  const text = `${headline}\n\n${item.from} asked for access to ${item.label}.${item.note ? `\n\nNote: "${item.note}"` : ''}\n\nReview and approve in Vernacular HQ:\n${url}\n`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.alabaster}"><div style="display:none;max-height:0;overflow:hidden">${esc(headline)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};font-family:${FONT};color:${C.black}">
<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="padding:28px 24px;vertical-align:bottom"><img src="${SITE}/img/wordmark.png" width="167" height="40" alt="Vernacular" style="display:block;width:167px;height:auto;border:0"></td>
<td align="right" style="padding:0;vertical-align:bottom">${stepMark()}</td></tr></table></td></tr>
<tr><td style="padding:32px 24px 10px">
<div style="font-size:13px;font-weight:600;color:${C.orange};margin-bottom:6px">Access request</div>
<div style="font-size:28px;line-height:33px;font-weight:700;letter-spacing:-.5px">${esc(headline)}</div>
</td></tr>
<tr><td style="padding:0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td style="padding:16px 0;border-top:1px solid ${C.line}">
<div style="font-size:15px;line-height:23px;color:${C.ink}"><b>${esc(item.from)}</b> requested access to <b>${esc(item.label)}</b>.</div>
${item.note ? `<div style="margin-top:10px;padding:12px 14px;background:${C.alabaster};border-left:3px solid ${C.orange};font-size:15px;line-height:22px;color:${C.black}">“${esc(item.note)}”</div>` : ''}
</td></tr></table></td></tr>
<tr><td style="padding:16px 24px 12px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:4px"><a href="${esc(url)}" style="display:inline-block;padding:14px 22px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none">Review in Vernacular HQ</a></td></tr></table></td></tr>
<tr><td style="padding:8px 24px 32px;font-size:13px;line-height:19px;color:${C.mute}">Sent to Vernacular Workspace admins.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: headline, text, html };
}

function mentionUrl(item) {
  const t = item.type || 'general';
  if (t === 'holler' && item.target) return `${SITE}/team?view=workspace&holler=${encodeURIComponent(item.target)}`;
  if ((t === 'chat' || t === 'message') && item.g) return linkTo(item.g, item.target || undefined);
  if (t === 'task' && item.target) return `${SITE}/team?view=workspace&v=office&t=${item.target}`;
  if (t === 'goal' && item.target) return `${SITE}/team?view=workspace&v=goals&gl=${item.target}`;
  if (t === 'project' && item.target) return `${SITE}/team?view=workspace&v=projects&pr=${item.target}`;
  if (t === 'page' && item.target) return item.g ? `${SITE}/team?view=workspace&v=projects&pr=${item.g}&tab=docs&pg=${item.target}` : `${SITE}/team?view=workspace&v=docs&pg=${item.target}`;
  return `${SITE}/team?view=workspace&v=hq`;
}

export function mentionMailBody(item) {
  const who = first(item.from || 'A teammate');
  const where = item.title || 'Vernacular Workspace';
  const headline = `${who} tagged you in ${where}`;
  const url = mentionUrl(item);
  const body = item.text || `${who} mentioned you in ${where}.`;
  const text = `${headline}\n\n${item.quote ? `“${item.quote}”\n\n` : ''}${body}\n\nOpen in Workspace:\n${url}\n`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.alabaster}"><div style="display:none;max-height:0;overflow:hidden">${esc(body)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};font-family:${FONT};color:${C.black}">
<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="padding:28px 24px;vertical-align:bottom"><img src="${SITE}/img/wordmark.png" width="167" height="40" alt="Vernacular" style="display:block;width:167px;height:auto;border:0"></td>
<td align="right" style="padding:0;vertical-align:bottom">${stepMark()}</td></tr></table></td></tr>
<tr><td style="padding:32px 24px 10px">
<div style="font-size:13px;line-height:18px;font-weight:600;color:${C.orange}"><span style="display:inline-block;width:8px;height:8px;${fill(C.orange)};vertical-align:middle;margin-right:7px"></span>Tagged you · ${esc(where)}</div>
<div style="margin-top:8px;font-size:28px;line-height:33px;font-weight:700;letter-spacing:-.5px;color:${C.black}">${esc(headline)}</div></td></tr>
<tr><td style="padding:6px 24px 20px">${item.quote ? `<div style="margin-bottom:10px;padding:10px 14px;background:${C.alabaster};border-left:3px solid ${C.orange};font-size:14px;line-height:20px;font-style:italic;color:${C.ink}">“${esc(item.quote)}”</div>` : ''}<div style="padding:14px 16px;background:${C.alabaster};border-radius:4px;font-size:15px;line-height:22px;color:${C.black};white-space:pre-wrap;word-break:break-word"><b>${esc(item.from || who)}</b><br>${esc(body)}</div></td></tr>
<tr><td style="padding:4px 24px 16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:4px"><a href="${esc(url)}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none">Open in Workspace</a></td></tr></table></td></tr>
<tr><td style="padding:8px 24px 32px;font-size:13px;line-height:19px;color:${C.mute}">Sent automatically because you hadn’t seen this tag in Workspace after 5 minutes. Replies to this email are not seen by anyone.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: headline, text, html };
}

async function mentionMail(d, s) {
  const all = await d.rpc('ws_job_mention_mail');
  const failed = [];
  for (const item of all || []) {
    if (item.devices?.length) {
      await push(d, s, item.devices, {
        title: `${first(item.from)} tagged you in ${item.title || 'Workspace'}`,
        body: item.text || 'Open in Vernacular Workspace',
        url: mentionUrl(item),
        tag: `mention-${item.id}`,
      }).catch(() => {});
    }
    if (process.env.RESEND_API_KEY) {
      const m = mentionMailBody(item);
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [item.to], ...m }) }).catch((e) => ({ ok: false, status: e.message }));
      if (!r.ok) { console.error('Mention email not sent', r.status); failed.push(item.id); }
    }
  }
  if (failed.length) await d.rpc('ws_job_mention_mail_failed', { p_ids: failed }).catch(() => {});
  return all?.length || 0;
}

export function groupDigestMailBody(item) {
  const grp = item.group || 'your group';
  const cnt = Number(item.count || 0);
  const headline = `${cnt} new messages in ${grp} while you were away`;
  const url = linkTo(item.g);
  const senders = Array.isArray(item.senders) ? item.senders.slice(0, 4) : [];
  const whoLine = senders.length ? `${senders.join(', ')}${item.senders.length > 4 ? ` and ${item.senders.length - 4} others` : ''}` : 'Your teammates';
  const preview = Array.isArray(item.preview) ? item.preview.slice(0, 3) : [];
  const text = `${headline}\n\n${whoLine} have been active in ${grp}.\n\n${preview.map((m) => `${m.from}: ${m.text || 'Shared a file'}`).join('\n')}\n\nCatch up in ${grp}:\n${url}\n\nYou weren’t tagged directly, so this digest arrived because the group has been busy while you were away.\n`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.alabaster}"><div style="display:none;max-height:0;overflow:hidden">${esc(`${whoLine} sent ${cnt} messages in ${grp}`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};font-family:${FONT};color:${C.black}">
<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="padding:28px 24px;vertical-align:bottom"><img src="${SITE}/img/wordmark.png" width="167" height="40" alt="Vernacular" style="display:block;width:167px;height:auto;border:0"></td>
<td align="right" style="padding:0;vertical-align:bottom">${stepMark()}</td></tr></table></td></tr>
<tr><td style="padding:32px 24px 10px">
<div style="font-size:13px;line-height:18px;font-weight:600;color:${C.orange}"><span style="display:inline-block;width:8px;height:8px;${fill(C.orange)};vertical-align:middle;margin-right:7px"></span>Group catch-up · ${esc(grp)}</div>
<div style="margin-top:8px;font-size:28px;line-height:33px;font-weight:700;letter-spacing:-.5px;color:${C.black}">${esc(headline)}</div>
<div style="margin-top:8px;font-size:15px;line-height:22px;color:${C.ink}">${esc(whoLine)} posted in <b>${esc(grp)}</b>. Here’s a quick peek at the latest messages:</div></td></tr>
${preview.map((m) => `<tr><td style="padding:0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td style="padding:12px 0;border-top:1px solid ${C.line}">
<div style="font-size:13px;line-height:18px;color:${C.mute}"><b style="color:${C.black}">${esc(m.from)}</b> · ${time(m.at)}</div>
<div style="margin-top:3px;font-size:15px;line-height:22px;color:${C.ink};white-space:pre-wrap;word-break:break-word">${esc(m.text || 'Shared a file')}</div></td></tr></table></td></tr>`).join('')}
<tr><td style="padding:20px 24px 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.orange}" style="${fill(C.orange)};border-radius:4px"><a href="${esc(url)}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none">Catch up in ${esc(grp)}</a></td></tr></table></td></tr>
<tr><td style="padding:8px 24px 32px;font-size:13px;line-height:19px;color:${C.mute}">You weren’t tagged directly — this digest was sent because ${cnt} messages piled up while you hadn’t visited ${esc(grp)}. Tagged messages still alert you by email after 5 minutes.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: headline, text, html };
}

async function groupDigestMail(d) {
  const all = await d.rpc('ws_job_group_digest');
  const failed = [];
  for (const item of all || []) {
    if (process.env.RESEND_API_KEY) {
      const m = groupDigestMailBody(item);
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [item.to], ...m }) }).catch((e) => ({ ok: false, status: e.message }));
      if (!r.ok) { console.error('Group digest email not sent', r.status); failed.push({ g: item.g, to: item.to }); }
    }
  }
  if (failed.length) await d.rpc('ws_job_group_digest_failed', { p_items: failed }).catch(() => {});
  return all?.length || 0;
}

function icsEsc(v) {
  return String(v ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function icsUtc(dt) {
  const d = new Date(dt);
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}
export function buildIcsCalendar(feed) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vernacular Studio//Workspace//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:Vernacular Workspace (${icsEsc(feed.name || 'Team')})`,
    'X-WR-TIMEZONE:Africa/Lagos',
  ];
  for (const h of feed.hollers || []) {
    const start = new Date(h.starts_at);
    const end = new Date(start.getTime() + (Number(h.duration_mins) || 30) * 60000);
    const joinUrl = `${SITE}/team?view=workspace&holler=${encodeURIComponent(h.code)}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:holler-${h.id}@vernacularltd.com`,
      `DTSTAMP:${icsUtc(new Date())}`,
      `DTSTART:${icsUtc(start)}`,
      `DTEND:${icsUtc(end)}`,
      `SUMMARY:${icsEsc(h.title)}`,
      `LOCATION:${icsEsc(joinUrl)}`,
      `DESCRIPTION:${icsEsc(`${h.notes ? `${h.notes}\n\n` : ''}Join Vernacular Holler: ${joinUrl}`)}`,
      `URL:${joinUrl}`,
      'END:VEVENT',
    );
  }
  for (const t of feed.tasks || []) {
    const url = `${SITE}/team?view=workspace&v=office&t=${t.id}`;
    lines.push('BEGIN:VEVENT', `UID:task-${t.id}@vernacularltd.com`, `DTSTAMP:${icsUtc(new Date())}`);
    if (t.due_time && /^\d{2}:\d{2}$/.test(t.due_time)) {
      const start = new Date(`${t.due}T${t.due_time}:00+01:00`);
      const end = new Date(start.getTime() + 30 * 60000);
      lines.push(`DTSTART:${icsUtc(start)}`, `DTEND:${icsUtc(end)}`);
    } else {
      const day = String(t.due).replace(/-/g, '');
      const next = new Date(`${t.due}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      const nextDay = next.toISOString().slice(0, 10).replace(/-/g, '');
      lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${nextDay}`);
    }
    lines.push(
      `SUMMARY:${icsEsc(`Task: ${t.title}`)}`,
      `DESCRIPTION:${icsEsc(`${t.desc ? `${t.desc}\n\n` : ''}Open task: ${url}`)}`,
      `URL:${url}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

function buildFallbackGcalUrl({ title, startsAt, durationMins = 30, details = '', location = '' }) {
  const s = new Date(startsAt || Date.now());
  const e = new Date(s.getTime() + (Number(durationMins) || 30) * 60000);
  const fmt = (dt) => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const u = new URL('https://calendar.google.com/calendar/render');
  u.searchParams.set('action', 'TEMPLATE');
  u.searchParams.set('text', title || 'Vernacular Holler');
  u.searchParams.set('dates', `${fmt(s)}/${fmt(e)}`);
  if (details) u.searchParams.set('details', details);
  if (location) u.searchParams.set('location', location);
  return u.toString();
}

async function userEmailFromToken(d, token) {
  if (!token) return null;
  const r = await fetch(`${d.url}/auth/v1/user`, { headers: { apikey: PUBLISHABLE, Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!r?.ok) return null;
  const u = await r.json().catch(() => null);
  return u?.email ? String(u.email).toLowerCase() : null;
}

async function job(d, s, b) {
  if (b.job === 'setup') { await setup(d, s); return 0; }
  if (b.job === 'mail') return mail(d);
  if (b.job === 'group_digest') return groupDigestMail(d);
  if (b.job === 'holler_mail') return hollerMail(d);
  if (b.job === 'reminder_mail') return reminderMail(d, s);
  if (b.job === 'mention_mail') return mentionMail(d, s);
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
  if (b.job === 'task') {
    const x = await d.rpc('ws_job_task_devices', { p_to: b.to, p_by: b.by });
    if (!x) return 0;
    const who = first(x.from);
    const title = b.kind === 'comment' ? `${who} commented on a task` : b.kind === 'recurring' ? 'Recurring task due' : `${who} assigned you a task`;
    const body = b.kind === 'comment' && b.text ? `${b.title}: ${b.text}` : b.title;
    const pushed = await push(d, s, x.to, { title, body, url: `${SITE}/team?view=workspace&v=office&t=${b.id}`, tag: `task-${b.id}` });
    if (b.kind === 'comment' && b.text && process.env.RESEND_API_KEY && x.emails?.length) {
      const m = taskCommentMailBody({ from: x.from || 'A teammate', title: b.title, text: b.text, id: b.id });
      await Promise.all(x.emails.map((rec) => fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [rec.email], ...m }),
      }).catch(() => {})));
    }
    return pushed;
  }
  if (b.job === 'access_request') {
    const x = await d.rpc('ws_job_task_devices', { p_to: b.to || [], p_by: b.who });
    if (!x) return 0;
    const fromName = x.from || String(b.who || '').split('@')[0];
    const pushed = await push(d, s, x.to, {
      title: `${first(fromName)} requested access`,
      body: `${b.label}${b.note ? ` — ${b.note}` : ''}`,
      url: `${SITE}/team?view=workspace&v=hq`,
      tag: `access-${b.id}`,
    });
    if (process.env.RESEND_API_KEY && x.emails?.length) {
      const m = accessRequestMailBody({ from: fromName, label: b.label, note: b.note });
      await Promise.all(x.emails.map((rec) => fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [rec.email], ...m }),
      }).catch(() => {})));
    }
    return pushed;
  }
  return null;
}

async function authWorkspace(d, token) {
  if (!token) return false;
  const r = await fetch(`${d.url}/rest/v1/rpc/ws_beat`, { method: 'POST', headers: { apikey: PUBLISHABLE, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
  return r.ok;
}

// Connection details for a call. Without the Cloudflare keys, calls still work on most Wi-Fi and home networks.
async function ice(d, token) {
  if (!await authWorkspace(d, token)) return null; // the database decides who is on the team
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

// Decode common HTML entities in titles and og: tags
function unescHtml(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function isSafePublicHost(h) {
  const host = h.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const [a, b] = host.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return false;
  }
  if (host.includes(':')) return false; // skip IPv6 literals
  return host.includes('.');
}
// Links and webhooks are typed by people, so the server only ever calls real public addresses: not this
// machine, not a private network, and not a public name that points at one.
const PRIVATE = new BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) PRIVATE.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVATE.addSubnet(a, n, 'ipv6');
export async function publicAddress(raw) {
  let u; try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || !isSafePublicHost(u.hostname)) return false;
  const ips = await dns.promises.lookup(u.hostname, { all: true }).catch(() => []);
  return ips.length > 0 && ips.every((x) => !PRIVATE.check(x.address, x.family === 6 ? 'ipv6' : 'ipv4'));
}
// follows redirects one at a time, checking each address before calling it
async function safeFetch(raw, init) {
  let url = raw;
  for (let i = 0; i < 6; i++) {
    if (!await publicAddress(url)) return null;
    const r = await fetch(url, { ...init, redirect: 'manual' });
    const to = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (!to) return { r, url };
    r.body?.cancel().catch(() => {});
    url = new URL(to, url).href;
  }
  return null;
}

// Connecting Google: the "state" that comes back says whose account it is, so it is signed, lasts 10 minutes and
// only works in the browser that started it. Without this, anyone could connect a calendar to someone else.
const NONCE = 'vws_g';
const nonceOf = (req) => new RegExp(`(?:^|;\\s*)${NONCE}=([\\w-]{20,})`).exec(req.headers?.cookie || '')?.[1] || '';
const sign = (body, secret) => createHmac('sha256', secret).update(body).digest('base64url');
export function makeState(email, nonce, secret, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ email, nonce, exp: now + 600000 })).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}
export function readState(raw, nonce, secret, now = Date.now()) {
  const [body, sig] = String(raw || '').split('.');
  if (!body || !same(sig, sign(body, secret))) return null;
  const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  return s.exp > now && s.email && same(s.nonce, nonce) ? s.email : null;
}
function googleEmbed(u) {
  const h = u.hostname.replace(/^www\./, ''), p = u.pathname;
  if (h === 'docs.google.com') {
    const m = /^\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/.exec(p);
    if (m) return `https://docs.google.com/${m[1]}/d/${m[2]}/preview`;
    const f = /^\/forms\/d\/(e\/)?([a-zA-Z0-9_-]+)/.exec(p);
    if (f) return `https://docs.google.com/forms/d/${f[1] || ''}${f[2]}/viewform?embedded=true`;
  }
  if (h === 'drive.google.com') {
    const m = /^\/file\/d\/([a-zA-Z0-9_-]+)/.exec(p);
    if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
    const id = u.searchParams.get('id');
    if (id && /^[a-zA-Z0-9_-]{10,}$/.test(id)) return `https://drive.google.com/file/d/${id}/preview`;
  }
  return null;
}
function extractMeta(html, prop) {
  const rx = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
  const m = rx.exec(html);
  return m ? unescHtml(m[1] || m[2]) : '';
}
const GOOGLE_GENERIC = /^(google docs|google sheets|google slides|google forms|google drive|google drive: sign-in|sign in - google accounts|google accounts|access denied|request access|meet google drive.*)$/i;

export async function fetchLinkPreview(rawUrl) {
  let u; try { u = new URL(String(rawUrl || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || !isSafePublicHost(u.hostname)) return null;
  const embed = googleEmbed(u);
  const isGoogle = /(^|\.)(docs|drive)\.google\.com$/i.test(u.hostname);
  try {
    const got = await safeFetch(u.href, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VernacularWorkspace/1.0)', Accept: 'text/html,application/xhtml+xml' },
    });
    if (!got) return { title: '', image: null, embed, private: false };
    const { r } = got, finalUrl = new URL(got.url);
    if (isGoogle && /(^|\.)accounts\.google\.com$/i.test(finalUrl.hostname)) {
      return { title: '', image: null, embed, private: true };
    }
    if (!r.ok) {
      return { title: '', image: null, embed, private: r.status === 401 || r.status === 403 };
    }
    const ct = r.headers.get('content-type') || '';
    if (!ct.includes('text/html')) return { title: '', image: null, embed, private: false };
    const reader = r.body?.getReader();
    let html = '';
    if (reader) {
      const dec = new TextDecoder();
      while (html.length < 131072) {
        const { done, value } = await reader.read();
        if (done) break;
        html += dec.decode(value, { stream: true });
        if (/<\/head>/i.test(html)) break;
      }
      reader.cancel().catch(() => {});
    } else {
      html = (await r.text()).slice(0, 131072);
    }
    let title = extractMeta(html, 'og:title') || extractMeta(html, 'twitter:title') || unescHtml((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '');
    const imgRaw = extractMeta(html, 'og:image') || extractMeta(html, 'twitter:image');
    let image = null;
    if (imgRaw) {
      try { const iu = new URL(imgRaw, finalUrl.href); if (iu.protocol === 'https:') image = iu.href; } catch { /* ignore */ }
    }
    let priv = false;
    if (isGoogle) {
      if (GOOGLE_GENERIC.test(title)) { title = ''; priv = true; }
      else title = title.replace(/\s*[-–—]\s*Google\s+(Docs|Sheets|Slides|Drive|Forms)\s*$/i, '').trim();
    }
    return { title: title.slice(0, 120), image, embed, private: priv };
  } catch {
    return { title: '', image: null, embed, private: false };
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const d = db();
  if (!d) return res.status(503).json({ error: 'Not set up' });

  // Allow GET strictly for live personal .ics calendar subscription & Google OAuth callback
  if (req.method === 'GET') {
    const q = req.query || Object.fromEntries(new URL(req.url || '/', SITE).searchParams);
    if (q.action === 'ics' && q.token && /^[a-f0-9]{16,80}$/i.test(String(q.token))) {
      try {
        const feed = await d.rpc('ws_job_ics_feed', { p_token: String(q.token) });
        if (!feed) return res.status(404).json({ error: 'Calendar feed not found' });
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.setHeader('Content-Disposition', 'inline; filename="vernacular-workspace.ics"');
        return res.status(200).send(buildIcsCalendar(feed));
      } catch (e) {
        console.error('ICS feed error', e.message);
        return res.status(500).json({ error: 'Could not build calendar feed' });
      }
    }
    if (q.action === 'google_callback' && q.code && q.state) {
      const cid = process.env.GOOGLE_CLIENT_ID;
      const csec = process.env.GOOGLE_CLIENT_SECRET;
      if (!cid || !csec) return res.status(503).json({ error: 'Google OAuth is not configured' });
      try {
        const email = readState(q.state, nonceOf(req), csec);
        if (!email) throw new Error('The sign-in did not start here, or took too long');
        const redirectUri = `${SITE}/api/workspace?action=google_callback`;
        const tr = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code: String(q.code), client_id: cid, client_secret: csec,
            redirect_uri: redirectUri, grant_type: 'authorization_code',
          }),
        });
        const tok = await tr.json();
        if (!tr.ok || !tok.access_token) throw new Error(tok.error || 'Token exchange failed');
        const info = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${tok.access_token}` },
        }).then((r) => r.json()).catch(() => ({}));
        const scopes = String(tok.scope || '').split(' ').filter(Boolean);
        await d.rpc('ws_job_oauth_save', {
          p_email: email,
          p_provider: 'google_calendar',
          p_label: info.email || email,
          p_scopes: scopes,
          p_tokens: { access_token: tok.access_token, refresh_token: tok.refresh_token || null, expires_at: Date.now() + (Number(tok.expires_in) || 3600) * 1000 },
        });
        res.setHeader('Location', `${SITE}/team?view=workspace&v=integrations&connected=google`);
        return res.status(302).end();
      } catch (e) {
        console.error('Google callback error', e.message);
        res.setHeader('Location', `${SITE}/team?view=workspace&v=integrations&connected=error`);
        return res.status(302).end();
      }
    }
    return res.status(405).json({ error: 'POST only' });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {};
  try {
    if (b.action === 'ice') {
      const servers = await ice(d, (req.headers.authorization || '').replace(/^Bearer /, ''));
      return servers ? res.status(200).json({ iceServers: servers }) : res.status(401).json({ error: 'Sign in first' });
    }
    if (b.action === 'preview') {
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (!await authWorkspace(d, token)) return res.status(401).json({ error: 'Sign in first' });
      const meta = await fetchLinkPreview(b.url);
      return meta ? res.status(200).json(meta) : res.status(400).json({ error: 'Invalid link' });
    }
    if (b.action === 'google_auth_url') {
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (!await authWorkspace(d, token)) return res.status(401).json({ error: 'Sign in first' });
      const cid = process.env.GOOGLE_CLIENT_ID;
      const csec = process.env.GOOGLE_CLIENT_SECRET;
      if (!cid || !csec) return res.status(200).json({ configured: false });
      const email = await userEmailFromToken(d, token);
      if (!email) return res.status(401).json({ error: 'Sign in first' });
      const nonce = nonceOf(req) || randomBytes(24).toString('base64url');
      res.setHeader('Set-Cookie', `${NONCE}=${nonce}; Path=/api/workspace; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
      const state = makeState(email, nonce, csec);
      const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      u.searchParams.set('client_id', cid);
      u.searchParams.set('redirect_uri', `${SITE}/api/workspace?action=google_callback`);
      u.searchParams.set('response_type', 'code');
      u.searchParams.set('access_type', 'offline');
      u.searchParams.set('prompt', 'consent');
      u.searchParams.set('scope', 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email');
      u.searchParams.set('state', state);
      return res.status(200).json({ configured: true, url: u.toString() });
    }
    if (b.action === 'gcal_sync_event') {
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (!await authWorkspace(d, token)) return res.status(401).json({ error: 'Sign in first' });
      const fallbackUrl = buildFallbackGcalUrl(b);
      const cid = process.env.GOOGLE_CLIENT_ID;
      const csec = process.env.GOOGLE_CLIENT_SECRET;
      const email = await userEmailFromToken(d, token);
      if (!cid || !csec || !email) return res.status(200).json({ synced: false, fallbackUrl });
      const conn = await d.rpc('ws_job_oauth_get', { p_email: email, p_provider: 'google_calendar' });
      if (!conn?.tokens?.access_token && !conn?.tokens?.refresh_token) {
        return res.status(200).json({ synced: false, fallbackUrl });
      }
      let accessToken = conn.tokens.access_token;
      if (conn.tokens.refresh_token && (!accessToken || (conn.tokens.expires_at && Date.now() > conn.tokens.expires_at - 60000))) {
        const rr = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: cid, client_secret: csec,
            refresh_token: conn.tokens.refresh_token, grant_type: 'refresh_token',
          }),
        }).then((r) => r.json()).catch(() => ({}));
        if (rr.access_token) {
          accessToken = rr.access_token;
          await d.rpc('ws_job_oauth_save', {
            p_email: email, p_provider: 'google_calendar', p_label: conn.account_label || email,
            p_scopes: conn.scopes || [], p_tokens: { access_token: accessToken, expires_at: Date.now() + (Number(rr.expires_in) || 3600) * 1000 },
          }).catch(() => {});
        }
      }
      const start = new Date(b.startsAt || Date.now());
      const end = new Date(start.getTime() + (Number(b.durationMins) || 30) * 60000);
      const evBody = {
        summary: b.title || 'Vernacular Holler',
        description: b.details || '',
        location: b.location || '',
        start: { dateTime: start.toISOString(), timeZone: 'Africa/Lagos' },
        end: { dateTime: end.toISOString(), timeZone: 'Africa/Lagos' },
        attendees: Array.isArray(b.guests) ? b.guests.filter(Boolean).map((e) => ({ email: e })) : undefined,
      };
      const endpoint = b.eventId
        ? `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(b.eventId)}`
        : 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
      const gr = await fetch(endpoint, {
        method: b.eventId ? 'PATCH' : 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(evBody),
      });
      if (!gr.ok) return res.status(200).json({ synced: false, fallbackUrl });
      const ev = await gr.json();
      return res.status(200).json({ synced: true, eventId: ev.id, htmlLink: ev.htmlLink || fallbackUrl });
    }
    if (b.action === 'webhook_test') {
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (!await authWorkspace(d, token)) return res.status(401).json({ error: 'Sign in first' });
      let u; try { u = new URL(String(b.url || '').trim()); } catch { return res.status(400).json({ error: 'Invalid webhook URL' }); }
      if (!await publicAddress(u.href)) return res.status(400).json({ error: 'Use a public https:// webhook URL' });
      const wr = await fetch(u.href, {
        method: 'POST',
        redirect: 'manual', // a webhook answers where it is; never pass it on somewhere else
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'VernacularWorkspace/1.0' },
        body: JSON.stringify({
          event: b.event || 'workspace.test',
          source: 'Vernacular Workspace',
          sent_at: new Date().toISOString(),
          message: 'Test event from Vernacular Workspace Integrations Hub.',
        }),
      }).catch((e) => ({ ok: false, status: e.message }));
      return res.status(200).json({ ok: !!wr.ok, status: wr.status });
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
