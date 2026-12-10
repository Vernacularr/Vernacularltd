// Links page stats: the page at vernacularltd.com/links sends a "view" when it opens and a "click"
// when someone taps a link or a profile icon. This records them for the Stats tab in /team.
// No IP address is stored: a one-way code made from it, the browser and the date counts unique
// visitors for a day and can't be turned back. Bots and link previews are ignored.
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (as api/insights.js).
import { createHash } from 'node:crypto';

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|slack|embedly|curl|wget|python|node-fetch|headless|lighthouse|pingdom|monitor/i;

// a source given in the bio link (/links?src=ig) wins, then the app's built-in browser, then the page they came from
const SRC = { ig: 'Instagram', instagram: 'Instagram', tt: 'TikTok', tiktok: 'TikTok', x: 'X', twitter: 'X', yt: 'YouTube', youtube: 'YouTube',
  li: 'LinkedIn', linkedin: 'LinkedIn', fb: 'Facebook', facebook: 'Facebook', wa: 'WhatsApp', whatsapp: 'WhatsApp', email: 'Email', qr: 'QR code' };
function sourceOf(src, ua, ref) {
  const s = String(src || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
  if (s) return SRC[s] || s.replace(/^./, (c) => c.toUpperCase());
  if (/Instagram/.test(ua)) return 'Instagram';
  if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'TikTok';
  if (/FBAN|FBAV|FB_IAB/.test(ua)) return 'Facebook';
  if (/LinkedInApp/.test(ua)) return 'LinkedIn';
  if (/Twitter/i.test(ua)) return 'X';
  let host = '';
  try { host = new URL(ref).hostname.replace(/^(www|m|l|lm)\./, ''); } catch { return 'Direct'; }
  if (!host) return 'Direct';
  if (/instagram\.com$/.test(host)) return 'Instagram';
  if (/tiktok\.com$/.test(host)) return 'TikTok';
  if (/^(t\.co|x\.com|twitter\.com)$/.test(host)) return 'X';
  if (/youtube\.com$|youtu\.be$/.test(host)) return 'YouTube';
  if (/linkedin\.com$|lnkd\.in$/.test(host)) return 'LinkedIn';
  if (/facebook\.com$/.test(host)) return 'Facebook';
  if (/^google\./.test(host)) return 'Google';
  if (/vernacularltd\.com$/.test(host)) return 'Our website';
  return host.slice(0, 60);
}
const deviceOf = (ua) => (/iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|Android|iPhone|iPod/i.test(ua) ? 'Phone' : 'Desktop');

// the published page, kept for a minute, so a click is only counted for a link that's really on it
let cache = { at: 0, doc: null };
async function livePage(url, headers) {
  if (Date.now() - cache.at < 60e3) return cache.doc;
  const r = await fetch(`${url}/rest/v1/link_page?id=eq.1&select=live`, { headers });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  cache = { at: Date.now(), doc: (await r.json())[0]?.live || null };
  return cache.doc;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).end();
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || BOT.test(ua)) return res.status(204).end();

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || !['view', 'click'].includes(body.kind)) return res.status(400).end();

  const headers = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' };
  try {
    const row = { kind: body.kind };
    if (body.kind === 'click') {
      const doc = await livePage(url, headers);
      const id = String(body.id || '').slice(0, 40);
      if (id.startsWith('social:')) {
        const s = (doc?.socials || []).find((x) => `social:${x.kind}` === id);
        if (!s) return res.status(204).end();
        Object.assign(row, { item_id: id, item_title: SRC[s.kind] || ({ website: 'Website', email: 'Email' })[s.kind] || s.kind, url: s.url });
      } else {
        const it = (doc?.items || []).find((x) => x.id === id && x.type === 'link');
        if (!it) return res.status(204).end();
        Object.assign(row, { item_id: id, item_title: String(it.title || '').slice(0, 120), url: String(it.url || '').slice(0, 500) });
      }
    }
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const day = new Date(Date.now() + 3600e3).toISOString().slice(0, 10); // Lagos date
    Object.assign(row, {
      source: sourceOf(body.src, ua, body.ref),
      country: /^[A-Z]{2}$/.test(req.headers['x-vercel-ip-country'] || '') ? req.headers['x-vercel-ip-country'] : null,
      device: deviceOf(ua),
      visitor: createHash('sha256').update(`${ip}|${ua}|${day}|${key.slice(-12)}`).digest('hex').slice(0, 20),
    });
    const r = await fetch(`${url}/rest/v1/link_events`, { method: 'POST', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text().catch(() => '')}`);
    return res.status(204).end();
  } catch (e) {
    console.error('links-event', e.message);
    return res.status(500).end();
  }
}
