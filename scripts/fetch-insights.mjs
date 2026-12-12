// Before every build: read the published articles and news from the database into
// src/insights/live.json and src/news/live.json, which the site and scripts/prerender.mjs are
// built from. A build stops if the database can't be reached, so a failed read never wipes
// anything off the live site (Vercel keeps the last good version up).
// `npm run dev` also runs this, but carries on with the last copy if it fails.
import fs from 'node:fs';

const URL_ = process.env.VITE_SUPABASE_URL || 'https://vsrgntdcrgnqpqsqcshi.supabase.co';
const KEY = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_85URjRMOoTt8iTxVO0NRPg_uAeoJ3C5';
const soft = process.argv.includes('--soft');

const LISTS = [
  { name: 'insights', fn: 'published_articles', out: 'src/insights/live.json' },
  { name: 'news', fn: 'published_news', out: 'src/news/live.json', sample: 'supabase/news-seed.json' },
];

for (const { name, fn, out, sample } of LISTS) {
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) throw new Error(`database said ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const rows = await r.json();
    fs.writeFileSync(out, JSON.stringify(rows));
    console.log(`${name}: ${rows.length} published`);
  } catch (e) {
    if (!soft) { console.error(`${name}: couldn't read what's published: ${e.message}`); process.exit(1); }
    if (!fs.existsSync(out)) fs.writeFileSync(out, sample ? fs.readFileSync(sample, 'utf8') : '[]');
    console.warn(`${name}: couldn't refresh (${e.message}); using the last copy`);
  }
}
