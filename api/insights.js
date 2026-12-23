// Articles and news: emails and publishing for the editor in /team.
//   review     a writer sent an article for review: email the approvers (Mary) the private preview link
//   decision   an approver approved it or asked for changes: email the writer
//   publish    put an approved article on the site, then rebuild the site so it gets its own search-ready page
//   unpublish  take an article off the site, then rebuild
// The caller proves who they are with their sign-in token; the article is always read from the database.
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY (as api/notify.js), and
// VERCEL_DEPLOY_HOOK, the project's deploy hook address (Vercel: Settings, Git, Deploy Hooks).

import { missing, isNews, nounOf } from '../src/posts.js';
import { TYPES } from '../src/news/render.js';

const from = (section) => `Vernacular ${section} <website@vernacularltd.com>`;
const SITE = 'https://www.vernacularltd.com';
const PUBLISHABLE = process.env.SUPABASE_ANON_KEY || 'sb_publishable_85URjRMOoTt8iTxVO0NRPg_uAeoJ3C5';
const C = { black: '#171715', white: '#FFFFFF', alabaster: '#F2EEE3', orange: '#F75115', ink: '#45433F', mute: '#6E6B64', line: '#E4E0D5' };
const FONT = "'Outfit',Arial,Helvetica,sans-serif";
const fill = (c) => `background-color:${c};background-image:linear-gradient(${c},${c})`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const name = (email) => (email || '').split('@')[0].replace(/^./, (c) => c.toUpperCase());
const plain = (t) => String(t || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*+/g, '');
const today = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10); // Lagos date

function db() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const headers = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' };
  const call = async (path, init = {}) => {
    const r = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text().catch(() => '')}`);
    // a write that asks for nothing back gets an empty reply
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  };
  return {
    url,
    get: (path) => call(path),
    patch: (path, body) => call(path, { method: 'PATCH', body: JSON.stringify(body), headers: { Prefer: 'return=representation' } }),
    post: (path, body) => call(path, { method: 'POST', body: JSON.stringify(body), headers: { Prefer: 'return=minimal' } }),
  };
}

async function signedInEmail(url, token) {
  if (!token) return null;
  const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: PUBLISHABLE, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  const email = (u.email || '').toLowerCase();
  const ok = u.app_metadata?.provider === 'google' || (u.app_metadata?.provider === 'email' && u.email_confirmed_at);
  return email && ok ? email : null;
}

function email({ section, label, headline, rows, link, button, lead }) {
  const text = `${headline}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${button}: ${link}\n`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>u + .body .gm-screen{background:#000;mix-blend-mode:screen}u + .body .gm-diff{background:#000;mix-blend-mode:difference}</style></head>
<body class="body" style="margin:0;padding:0;background:${C.alabaster}">
<div style="display:none;max-height:0;overflow:hidden">${esc(headline)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.alabaster}"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;background:${C.white};font-family:${FONT};color:${C.black}">
<tr><td bgcolor="${C.black}" style="${fill(C.black)};padding:28px 24px">
  <img src="${SITE}/img/wordmark.png" width="150" height="36" alt="Vernacular" style="display:block;width:150px;height:auto;border:0">
  <div class="gm-screen" style="margin-top:6px"><div class="gm-diff" style="font-size:13px;line-height:18px;color:#BDB9AF;font-family:${FONT}">${esc(section)}</div></div>
</td></tr>
<tr><td style="padding:32px 24px 8px">
  <div style="font-size:14px;line-height:20px;font-weight:600;color:${C.black}"><span style="display:inline-block;width:10px;height:10px;${fill(C.orange)};vertical-align:middle;margin-right:8px"></span>${esc(label)}</div>
  <div style="margin-top:16px;font-size:30px;line-height:36px;font-weight:700;letter-spacing:-.5px;color:${C.black}">${esc(lead)}</div>
  <p style="margin:18px 0 0;font-size:16px;line-height:24px;color:${C.black}">${esc(headline)}</p>
</td></tr>
<tr><td style="padding:16px 24px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-top:1.5px solid ${C.black}">
  ${rows.map(([k, v]) => `<tr><td style="padding:12px 16px 12px 0;border-bottom:1px solid ${C.line};vertical-align:top;width:32%;font-size:14px;line-height:20px;color:${C.mute}">${esc(k)}</td>
    <td style="padding:12px 0;border-bottom:1px solid ${C.line};vertical-align:top;font-size:14px;line-height:20px;color:${C.black};white-space:pre-wrap;word-break:break-word">${esc(v)}</td></tr>`).join('')}
  </table>
</td></tr>
<tr><td style="padding:28px 24px 36px">
  <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
    <td bgcolor="${C.black}" style="${fill(C.black)};border-radius:4px"><a href="${esc(link)}" style="${fill(C.black)};border-radius:4px;display:inline-block;padding:14px 22px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.white};text-decoration:none"><span class="gm-screen"><span class="gm-diff" style="color:${C.white}">${esc(button)}</span></span></a></td>
  </tr></table>
</td></tr>
<tr><td style="background:${C.alabaster};padding:18px 24px;border-top:1px solid ${C.line}">
  <div style="font-size:12px;line-height:18px;color:${C.mute}">Sent by the Vernacular team dashboard. Reply to this email to reach the person who sent it.</div>
</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}

async function send(section, to, subject, body, replyTo) {
  if (!to.length || !process.env.RESEND_API_KEY) return;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: from(section), to, subject: subject.slice(0, 150), ...body, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text().catch(() => '')}`);
}

// rebuild the site so the article's page, the Insights list and the sitemap are written again
async function rebuild() {
  const hook = process.env.VERCEL_DEPLOY_HOOK;
  if (!hook) return false;
  const r = await fetch(hook, { method: 'POST' });
  return r.ok;
}

// the history line. The piece is already changed by now, so a failure here must not stop the rebuild
const record = (store, event) => store.post('article_events', event).catch((e) => console.error('Article history not saved', e));

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false }); }
  const store = db();
  if (!store) return res.status(503).json({ ok: false, error: 'The database is not connected.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const { action, id } = body || {};
  if (!['review', 'decision', 'publish', 'unpublish'].includes(action) || !/^[0-9a-f-]{36}$/i.test(id || '')) return res.status(400).json({ ok: false });

  const me = await signedInEmail(store.url, (req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!me) return res.status(401).json({ ok: false, error: 'Sign in again.' });
  const [person] = await store.get(`team_access?email=eq.${encodeURIComponent(me)}&select=email,can_write_insights,can_approve_insights`).catch(() => []);
  const approver = !!person?.can_approve_insights;
  if (!person || !(person.can_write_insights || approver)) return res.status(403).json({ ok: false, error: "You haven't been given articles and news." });

  try {
    const [a] = await store.get(`articles?id=eq.${id}&select=*`);
    if (!a) return res.status(404).json({ ok: false, error: 'That no longer exists.' });
    const doc = a.doc || {};
    const news = isNews(doc);
    const noun = nounOf(doc);
    const section = news ? 'News' : 'Insights';
    const title = plain(doc.headline) || `Untitled ${noun}`;
    const preview = `${SITE}/insights/preview/${a.preview_token}`;
    const open = `${SITE}/team?view=insights&id=${a.id}`;

    if (action === 'review') {
      if (a.status !== 'review') return res.status(409).json({ ok: false, error: 'It is not waiting for review.' });
      const approvers = (await store.get('team_access?can_approve_insights=eq.true&select=email')).map((p) => p.email).filter((e) => e !== me);
      await send(section, approvers, `Review needed: ${title}`, email({
        section,
        label: 'Needs your review', lead: title,
        headline: `${name(me)} has sent this ${noun} for review. Read the preview, then approve it or ask for changes in the dashboard.`,
        rows: [...(news ? [['Type', `News, ${TYPES[doc.category] || 'Launch'}`], ['Sent by', name(me)]]
          : [['For', { brands: 'Brands', agencies: 'Agencies', creators: 'Creators' }[doc.audience] || 'Brands'], ['Written by', doc.author?.name || name(me)]]), ['Preview (not live)', preview]],
        link: open, button: 'Review it',
      }), me);
      return res.status(200).json({ ok: true });
    }

    if (action === 'decision') {
      if (!approver || !['approved', 'changes'].includes(a.status) || a.reviewed_by !== me) return res.status(403).json({ ok: false });
      const to = [a.submitted_by || a.created_by].filter((e) => e && e !== me);
      const ok = a.status === 'approved';
      await send(section, to, ok ? `Approved: ${title}` : `Changes asked: ${title}`, email({
        section,
        label: ok ? 'Approved' : 'Changes asked', lead: title,
        headline: ok ? `${name(me)} approved your ${noun}. Publish it from the dashboard whenever you're ready.` : `${name(me)} has asked for changes. Make them, then send it for review again.`,
        rows: [...(a.review_note ? [['Note', a.review_note]] : []), ['Preview (not live)', preview]],
        link: open, button: ok ? 'Open it to publish' : 'Open it',
      }), me);
      return res.status(200).json({ ok: true });
    }

    if (action === 'publish') {
      if (a.status !== 'approved') return res.status(409).json({ ok: false, error: 'Mary needs to approve it first.' });
      const gaps = missing(doc);
      if (gaps.length) return res.status(422).json({ ok: false, error: `Add ${gaps.join(', ')} first.` });
      // an article keeps its first published date; a news story shows the date its writer set
      const date = (news ? doc.date || a.live?.date : a.live?.date || doc.date) || today();
      const live = { ...doc, date, ...(a.live ? { updated: today() } : {}) };
      const [next] = await store.patch(`articles?id=eq.${id}`, { live, doc: { ...doc, date }, published_at: a.published_at || new Date().toISOString() });
      await record(store, { article_id: id, actor: me, action: a.live ? 'updated' : 'published' });
      const rebuilt = await rebuild();
      return res.status(200).json({ ok: true, rebuilt, article: next });
    }

    // unpublish
    if (!a.live) return res.status(409).json({ ok: false, error: "It isn't on the site." });
    const [next] = await store.patch(`articles?id=eq.${id}`, { live: null });
    await record(store, { article_id: id, actor: me, action: 'unpublished' });
    const rebuilt = await rebuild();
    return res.status(200).json({ ok: true, rebuilt, article: next });
  } catch (e) {
    console.error('Insights action failed', action, e);
    return res.status(502).json({ ok: false, error: 'Something went wrong. Try again in a minute.' });
  }
}
