// Tries to cheat the payment and article rules, and the server code around them: node scripts/security-money-test.mjs
// In-memory database, pretend internet. Never touches anything live. Add "before" to see it without security-fixes.sql.
import { readFileSync } from 'node:fs';
import dns from 'node:dns';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const sql = (f) => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
// the article rules trust the database owner (the SQL editor), which is who runs this test, so that exception is taken out
const run = (s) => db.exec(s.replace(/create extension[^;]*;/gi, '').replace(/ or session_user = 'postgres'/g, ''));
await run(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage;
  grant usage on schema auth, storage to authenticated, service_role, anon;
  create table auth.users (id uuid default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, owner uuid);
  alter table storage.objects enable row level security;`);
for (const f of ['schema.sql', 'finance.sql', 'team-access.sql', 'migrate-pay-role.sql', 'line-managers.sql', 'saved-accounts.sql', 'ten-digit-accounts.sql', 'review-again.sql', 'decline-to-pay.sql', 'insights.sql', 'news.sql']) {
  try { await run(sql(f)); } catch (e) { console.log(`${f}: ${e.message}`); process.exit(1); }
}
if (process.argv[2] !== 'before') {
  const s = sql('security-fixes.sql').replace(/\r\n/g, '\n');
  const part = 'begin;\n' + s.slice(s.indexOf('-- ── 2. Payment'), s.indexOf('commit;') + 7);
  await run(part); await run(part); // safe to run twice
}

let bad = 0, n = 0;
const ok = (name, pass, got) => { n++; if (!pass) { bad++; console.log('OPEN', name, got === undefined ? '' : JSON.stringify(got)?.slice(0, 200)); } };
const p = (x) => `${x}@vernacularltd.com`;
for (const [who, a, pay] of [['tolu', false, false], ['ceo', true, false], ['fin', false, true]]) {
  await db.query('insert into public.team_access (email) values ($1) on conflict do nothing', [p(who)]);
  await db.query(`insert into public.finance_access (email, can_request, can_approve, can_pay) values ($1, true, $2, $3)
    on conflict (email) do update set can_approve = excluded.can_approve, can_pay = excluded.can_pay`, [p(who), a, pay]);
}
await db.query('update public.team_access set can_write_insights = true where email = $1', [p('tolu')]);
await db.query('update public.team_access set can_write_insights = true, can_approve_insights = true where email = $1', [p('ceo')]);
const as = async (who, q, args = []) => {
  await db.exec('begin; set local role authenticated');
  await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', email: p(who), app_metadata: { provider: 'google' } })]);
  try { const r = await db.query(q, args); await db.exec('commit'); return { rows: r.rows, n: r.affectedRows }; } catch (e) { await db.exec('rollback'); return { error: e.message }; }
};
const make = async (status) => {
  await db.exec('set session_replication_role = replica');
  const { rows } = await db.query(`insert into public.money_requests (type, status, requested_by, payee_type, payee_name, amount, purpose, bank_name, account_name, account_number, reviewed_by, reviewed_at, review_note, created_at)
    values ('payment', $1, $2, 'vendor', 'Lens', 5000, 'Hire', 'GTBank', 'Lens', '0123456789', $3, $4, 'Go ahead', '2026-12-01') returning id`,
  [status, p('tolu'), status === 'pending' ? null : p('ceo'), status === 'pending' ? null : '2026-12-02']);
  await db.exec('set session_replication_role = origin');
  return rows[0].id;
};
const row = async (id) => (await db.query('select * from public.money_requests where id = $1', [id])).rows[0];
const set = (who, id, s) => as(who, `update public.money_requests set ${s} where id = $1`, [id]);

// ── payment requests
let id = await make('pending');
await set('tolu', id, "payment_ref = 'FAKE-REF', created_at = '2020-01-01'");
let r = await row(id);
ok('the person asking cannot write a payment reference', !r.payment_ref, r.payment_ref);
ok('or change when it was asked for', new Date(r.created_at).getUTCFullYear() === 2026);
let o = await set('tolu', id, `status = 'cancelled', reviewed_by = '${p('ceo')}', reviewed_at = now(), review_note = 'Approved', paid_by = '${p('fin')}', paid_at = now()`);
r = await row(id);
ok('cancelling cannot carry a fake approval or payment', r.status === 'cancelled' && !r.reviewed_by && !r.paid_by && !r.paid_at, [o.error, r.reviewed_by, r.paid_by]);
id = await make('pending');
o = await set('ceo', id, `status = 'approved', paid_by = '${p('fin')}', paid_at = now(), payment_ref = 'X'`);
r = await row(id);
ok('approving cannot also mark it as paid by someone', r.status === 'approved' && r.reviewed_by === p('ceo') && !r.paid_by && !r.payment_ref, [o.error, r.paid_by]);
o = await as('fin', `insert into public.request_files (request_id, kind, name, path) values ($1, 'proof', 'r.pdf', $2)`, [id, `${id}/r.pdf`]);
ok('finance can still attach a receipt', !o.error, o.error);
o = await set('fin', id, `status = 'paid', payment_ref = 'T-1', reviewed_by = '${p('fin')}', review_note = 'I approved this'`);
r = await row(id);
ok('paying keeps the real approver, and the reference', r.status === 'paid' && r.reviewed_by === p('ceo') && r.payment_ref === 'T-1' && r.paid_by === p('fin'), [o.error, r.reviewed_by, r.payment_ref]);
await set('fin', id, "payment_ref = 'T-2'");
ok('the reference cannot be changed afterwards', (await row(id)).payment_ref === 'T-1');

const mine = await make('pending'), other = await make('pending');
for (const [name, path] of [['someone else’s folder', `${other}/bank.pdf`], ['a step out of the folder', `${mine}/../${other}/bank.pdf`], ['an empty step', `${mine}//bank.pdf`], ['a bare folder', `${mine}`]]) {
  o = await as('tolu', `insert into public.request_files (request_id, kind, name, path) values ($1, 'evidence', 'x', $2)`, [mine, path]);
  ok(`a file cannot point at ${name}`, !!o.error);
}
o = await as('tolu', `insert into public.request_files (request_id, kind, name, path) values ($1, 'evidence', 'x', $2)`, [mine, `${mine}/1-My..file.v2.pdf`]);
ok('a normal upload still works', !o.error, o.error);

// ── articles
o = await as('tolu', `insert into public.articles (slug, doc) values ('test-one', '{"headline":"x"}') returning id`);
const art = o.rows?.[0]?.id;
const get = async () => (await db.query('select * from public.articles where id = $1', [art])).rows[0];
await as('tolu', `update public.articles set reviewed_by = $2, review_note = 'Mary loves it', submitted_by = $2 where id = $1`, [art, p('ceo')]);
let a = await get();
ok('a writer cannot fake a review', !!art && !a.reviewed_by && !a.review_note && !a.submitted_by, [o.error, a?.reviewed_by, a?.review_note]);
await as('tolu', `update public.articles set status = 'review' where id = $1`, [art]);
o = await as('ceo', `update public.articles set status = 'changes', review_note = 'Shorter please' where id = $1`, [art]);
a = await get();
ok('asking for changes still works', a.status === 'changes' && a.review_note === 'Shorter please' && a.reviewed_by === p('ceo') && a.submitted_by === p('tolu'), [o.error, a.status]);
await as('tolu', `update public.articles set review_note = 'Perfect', doc = '{"headline":"y"}' where id = $1`, [art]);
a = await get();
ok('the note stays as the reviewer wrote it', a.review_note === 'Shorter please' && a.doc.headline === 'y', a.review_note);
await as('tolu', `update public.articles set status = 'review', review_note = null where id = $1`, [art]);
await as('ceo', `update public.articles set status = 'approved', review_note = null where id = $1`, [art]);
a = await get();
ok('approving still works', a.status === 'approved' && !a.review_note && a.reviewed_by === p('ceo'));

// ── the server: links, sign-in to Google, article pictures
if (process.argv[2] !== 'before') {
  const W = await import('../api/workspace.js');
  const names = { 'good.test': '93.184.216.34', 'inside.test': '10.0.0.5', 'meta.test': '169.254.169.254', 'six.test': '::1', 'mapped.test': '::ffff:127.0.0.1' };
  dns.promises.lookup = async (h) => { if (!names[h]) throw new Error('no such name'); return [{ address: names[h], family: names[h].includes(':') ? 6 : 4 }]; };
  for (const u of ['http://good.test/', 'https://inside.test/', 'https://meta.test/latest', 'https://six.test/', 'https://mapped.test/', 'https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://localhost/', 'https://a:b@good.test/', 'https://nowhere.test/']) ok(`the server will not call ${u}`, !await W.publicAddress(u));
  ok('it will call a normal site', await W.publicAddress('https://good.test/x'));
  const called = [];
  globalThis.fetch = async (u) => { called.push(String(u)); return String(u).includes('/hop') ? new Response('', { status: 302, headers: { location: 'https://meta.test/secret' } }) : String(u).includes('/move') ? new Response('', { status: 301, headers: { location: '/end' } }) : new Response('<title>Hello</title>', { headers: { 'content-type': 'text/html' } }); };
  await W.fetchLinkPreview('https://good.test/hop');
  ok('nor follow a link that hops to a private address', !called.some((u) => u.includes('meta.test')), called);
  ok('a normal redirect still previews', (await W.fetchLinkPreview('https://good.test/move'))?.title === 'Hello');

  const nonce = 'n'.repeat(32), st = W.makeState(p('tolu'), nonce, 'secret');
  ok('a Google sign-in that started here is accepted', W.readState(st, nonce, 'secret') === p('tolu'));
  const forged = Buffer.from(JSON.stringify({ email: p('ceo'), nonce, exp: Date.now() + 1e6 })).toString('base64url');
  ok('a made-up one is refused', !W.readState(forged, nonce, 'secret') && !W.readState(`${forged}.${st.split('.')[1]}`, nonce, 'secret'));
  ok('one from another browser is refused', !W.readState(st, 'm'.repeat(32), 'secret') && !W.readState(st, '', 'secret'));
  ok('an old one is refused', !W.readState(st, nonce, 'secret', Date.now() + 700000));

  const { renderArticle } = await import('../src/insights/render.js');
  const html = JSON.stringify(renderArticle({ audience: 'brands', title: 'x', blocks: [{ id: 'a', type: 'image', src: '/a.jpg', w: '1" onerror="alert(1)', h: 1 }, { id: 'b', type: 'image', src: '/b.jpg', w: 800, h: 600 }] }, 'x'));
  ok('a picture in an article cannot carry a script', !html.includes('onerror') && /width=\\"800\\" height=\\"600\\"/.test(html));
  const { csvSafe } = await import('../src/team/shared.js');
  ok('a downloaded sheet cannot carry a formula', csvSafe('=HYPERLINK("x")') === '\'=HYPERLINK("x")' && csvSafe('Ada') === 'Ada' && csvSafe(null) === '');
}
console.log(`${n - bad} of ${n} payment, article and server checks hold`);
process.exit(bad ? 1 : 0);
