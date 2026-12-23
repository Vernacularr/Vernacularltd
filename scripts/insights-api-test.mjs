// Checks api/insights.js end to end with a pretend database, email service and deploy hook.
// Run: node scripts/insights-api-test.mjs
// The pretend database answers like the real one: a write with "return=minimal" gets 201 and an empty body.
process.env.SUPABASE_URL = 'https://db.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
process.env.VERCEL_DEPLOY_HOOK = 'https://hook.test/deploy';
delete process.env.RESEND_API_KEY;

const { default: handler } = await import(process.argv[2] || '../api/insights.js');
const seed = await import('node:fs').then((fs) => JSON.parse(fs.readFileSync(new URL('../supabase/news-seed.json', import.meta.url), 'utf8')));
const story = (Array.isArray(seed) ? seed : Object.values(seed))[0];
const doc = story.doc || story;
const id = '11111111-1111-4111-8111-111111111111';

let row, events, rebuilds, historyDown;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/auth/v1/user')) return json({ email: 'writer@test.com', app_metadata: { provider: 'google' } });
  if (u.includes('team_access')) return json([{ email: 'writer@test.com', can_write_insights: true, can_approve_insights: false }]);
  if (u.includes('article_events')) {
    if (historyDown) return new Response('down', { status: 500 });
    events.push(JSON.parse(init.body).action);
    return new Response('', { status: 201 });
  }
  if (u.includes('articles?')) {
    if (init.method === 'PATCH') row = { ...row, ...JSON.parse(init.body) };
    return json([row]);
  }
  if (u.startsWith('https://hook.test')) { rebuilds++; return json({}); }
  throw new Error(`Unexpected request: ${u}`);
};
const call = async (action) => {
  const res = { code: 0, body: null, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { action, id } }, res);
  return res;
};
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${info}`}`); if (!ok) failed++; };
const reset = (over) => { row = { id, status: 'approved', doc, live: null, published_at: null, ...over }; events = []; rebuilds = 0; historyDown = false; };
const quiet = console.error; console.error = () => {};

for (const [name, action, over, event] of [
  ['publish', 'publish', {}, 'published'],
  ['publish changes', 'publish', { live: doc, published_at: '2026-12-10T09:00:00Z' }, 'updated'],
  ['take it off the site', 'unpublish', { live: doc }, 'unpublished'],
]) {
  reset(over);
  const r = await call(action);
  check(`${name}: no error`, r.code === 200 && r.body.ok, `${r.code} ${r.body?.error}`);
  check(`${name}: site rebuilds once`, rebuilds === 1 && r.body?.rebuilt === true, `rebuilds ${rebuilds}`);
  check(`${name}: written in the history`, events.join() === event, events.join());
}
reset({}); historyDown = true;
const h = await call('publish');
check('a history failure does not stop the rebuild', h.code === 200 && rebuilds === 1, `${h.code} rebuilds ${rebuilds}`);
reset({ status: 'review' });
const n = await call('publish');
check('not approved yet: refused, nothing goes live', n.code === 409 && !row.live && rebuilds === 0, `${n.code}`);
console.error = quiet;
console.log(failed ? `${failed} failed` : 'All passed');
process.exit(failed ? 1 : 0);
