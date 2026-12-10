// Before every build: read the published Insights articles from the database into
// src/insights/live.json, which the site and scripts/prerender.mjs are built from.
// A build stops if the database can't be reached, so a failed read never wipes the
// articles off the live site (Vercel keeps the last good version up).
// `npm run dev` also runs this, but carries on with the last copy if it fails.
import fs from 'node:fs';

const URL_ = process.env.VITE_SUPABASE_URL || 'https://vsrgntdcrgnqpqsqcshi.supabase.co';
const KEY = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_85URjRMOoTt8iTxVO0NRPg_uAeoJ3C5';
const out = 'src/insights/live.json';
const soft = process.argv.includes('--soft');

try {
  const r = await fetch(`${URL_}/rest/v1/rpc/published_articles`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) throw new Error(`database said ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const rows = await r.json();
  fs.writeFileSync(out, JSON.stringify(rows));
  console.log(`insights: ${rows.length} published article${rows.length === 1 ? '' : 's'}`);
} catch (e) {
  if (soft && fs.existsSync(out)) console.warn(`insights: couldn't refresh (${e.message}); using the last copy`);
  else if (soft) { fs.writeFileSync(out, '[]'); console.warn(`insights: couldn't read the articles (${e.message})`); }
  else { console.error(`insights: couldn't read the published articles: ${e.message}`); process.exit(1); }
}
