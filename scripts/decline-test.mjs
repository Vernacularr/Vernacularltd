// Checks "finance declines to pay": the real database rules (supabase/*.sql) in an in-memory Postgres, and
// the emails from api/notify.js with a pretend database and email service. Nothing here touches anything live.
// Run: node scripts/decline-test.mjs
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const file = (f) => db.exec(readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8').replace(/create extension[^;]*;/gi, ''));
await db.exec(`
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
for (const f of ['schema.sql', 'finance.sql', 'team-access.sql', 'migrate-pay-role.sql', 'line-managers.sql', 'saved-accounts.sql', 'ten-digit-accounts.sql', 'review-again.sql', 'decline-to-pay.sql', 'decline-to-pay.sql']) {
  try { await file(f); } catch (e) { console.log(`${f}: ${e.message}`); process.exit(1); }
}
// the payment part of security-fixes.sql, which replaces the same rules
const fixes = readFileSync(new URL('../supabase/security-fixes.sql', import.meta.url), 'utf8');
await db.exec(fixes.slice(fixes.indexOf('-- ── 2. Payment'), fixes.indexOf('-- ── 3. Articles')));
let failed = 0;
const check = (n, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${ok ? '' : ` | ${info}`}`); if (!ok) failed++; };
const p = (n) => `${n}@vernacularltd.com`;
// tolu asks, ceo approves, fin pays, sam is ordinary staff
for (const n of ['tolu', 'ceo', 'fin', 'sam']) await db.query('insert into public.team_access (email) values ($1) on conflict do nothing', [p(n)]);
for (const [n, a, pay] of [['tolu', false, false], ['ceo', true, false], ['fin', false, true], ['sam', false, false]]) {
  await db.query(`insert into public.finance_access (email, can_request, can_approve, can_pay) values ($1, true, $2, $3)
    on conflict (email) do update set can_request = true, can_approve = excluded.can_approve, can_pay = excluded.can_pay`, [p(n), a, pay]);
}
const as = async (n, q, args = []) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: p(n), app_metadata: { provider: 'google' } })}', false)`);
  try { return { rows: (await db.query(q, args)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec(`reset role; select set_config('request.jwt.claims', '', false)`); }
};
const make = async (status) => {
  await db.exec('set session_replication_role = replica');
  const { rows } = await db.query(`insert into public.money_requests (type, status, requested_by, payee_type, payee_name, amount, purpose, bank_name, account_name, account_number, reviewed_by, reviewed_at, review_note)
    values ('payment', $1, $2, 'vendor', 'Lens Studio', 420000, 'Studio hire', 'GTBank', 'Lens Studio', '0123456789', $3, now(), 'Go ahead') returning *`, [status, p('tolu'), status === 'pending' ? null : p('ceo')]);
  await db.exec('set session_replication_role = origin');
  return rows[0];
};
const row = async (id) => (await db.query('select * from public.money_requests where id = $1', [id])).rows[0];
const decline = (n, id, note) => as(n, `update public.money_requests set status = 'declined', decline_note = $2 where id = $1 returning *`, [id, note]);

let r = await make('approved');
let o = await decline('ceo', r.id, 'no'); check('an approver who does not pay cannot decline', /Only finance can decline/.test(o.error), JSON.stringify(o));
o = await decline('tolu', r.id, 'no'); check('the person who asked cannot decline', /Only finance can decline/.test(o.error), JSON.stringify(o));
o = await decline('sam', r.id, 'no'); check('other staff cannot touch it', !o.error ? o.rows.length === 0 : true, JSON.stringify(o));
o = await decline('fin', r.id, '   '); check('a reason is required', /Give a reason/.test(o.error), JSON.stringify(o));
check('it is still approved after all that', (await row(r.id)).status === 'approved');
o = await as('fin', `update public.money_requests set status = 'declined', decline_note = ' Client pulled out ', reviewed_by = 'x', review_note = 'x', paid_by = 'x', amount = 420000 where id = $1`, [r.id]);
let d = await row(r.id);
check('finance can decline an approved request', d.status === 'declined' && d.declined_by === p('fin') && !!d.declined_at && d.decline_note === 'Client pulled out', o.error || JSON.stringify(d));
check('the approval stays on record', d.reviewed_by === p('ceo') && d.review_note === 'Go ahead' && !d.paid_by);
const notes = (await db.query('select author, body from public.request_notes where request_id = $1', [r.id])).rows;
check('it shows in the request history', notes.some((n) => n.body === 'Finance declined to pay it: Client pulled out' && n.author === p('fin')), JSON.stringify(notes));
const log = (await db.query(`select * from public.audit_log order by id desc limit 1`)).rows[0];
check('it shows in the activity log', log.action === 'declined' && /approved by ceo@/.test(JSON.stringify(log)), JSON.stringify(log));
for (const s of ['paid', 'approved', 'pending', 'cancelled']) {
  for (const n of ['fin', 'ceo', 'tolu']) { o = await as(n, `update public.money_requests set status = $2 where id = $1`, [r.id, s]); check(`declined cannot become ${s} (${n})`, !!o.error, 'allowed'); }
}
await as('fin', `update public.money_requests set decline_note = 'changed', declined_by = 'x' where id = $1`, [r.id]);
d = await row(r.id); check('the reason cannot be rewritten later', d.decline_note === 'Client pulled out' && d.declined_by === p('fin'));
o = await as('fin', 'delete from public.money_requests where id = $1', [r.id]); check('nobody can delete the record', !!o.error && !!(await row(r.id)));
for (const s of ['pending', 'rejected', 'paid']) { r = await make(s); o = await decline('fin', r.id, 'no'); check(`a ${s} request cannot be declined`, !!o.error, 'allowed'); }
r = await make('approved'); await as('fin', `update public.money_requests set declined_by = 'x', decline_note = 'x', payment_ref = 'T1' where id = $1`, [r.id]);
d = await row(r.id); check('decline details cannot be set without declining', !d.declined_by && !d.decline_note);
r = await make('pending'); o = await as('ceo', `update public.money_requests set status = 'approved' where id = $1`, [r.id]); check('approving still works', (await row(r.id)).status === 'approved', o.error);
o = await as('fin', `update public.money_requests set status = 'paid' where id = $1`, [r.id]); check('paying still needs a receipt', /receipt/.test(o.error || ''), o.error);
await db.query(`insert into public.request_files (request_id, kind, name, path, uploaded_by) values ($1, 'proof', 'r.pdf', 'x/r.pdf', $2)`, [r.id, p('fin')]).catch((e) => console.log('receipt setup:', e.message));
o = await as('fin', `update public.money_requests set status = 'paid' where id = $1`, [r.id]); check('paying still works', (await row(r.id)).status === 'paid', o.error);

// ── the emails ──
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', RESEND_API_KEY: 'test' });
const { default: handler } = await import('../api/notify.js');
let caller, request, sent;
const json = (b) => new Response(JSON.stringify(b), { status: 200 });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/auth/v1/user')) return json({ email: caller, email_confirmed_at: 'x', app_metadata: { provider: 'google' } });
  if (u.includes('team_access')) return json([{ email: caller }]);
  if (u.includes('finance_access')) return json([{ email: p('ceo'), can_approve: true }, { email: p('fin'), can_pay: true }]);
  if (u.includes('money_requests')) return json([request]);
  if (u.includes('resend.com')) { sent.push(JSON.parse(init.body)); return json({ id: '1' }); }
  return json([]);
};
const mail = async (who, over = {}) => {
  caller = p(who); sent = [];
  request = { ...d, id: r.id, status: 'declined', declined_by: p('fin'), decline_note: 'Client pulled out <b>', requested_by: p('tolu'), reviewed_by: p('ceo'), ...over };
  const res = { status(c) { this.code = c; return this; }, json() { return this; }, setHeader() {} };
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { event: 'decided', id: r.id } }, res);
  return res.code;
};
let c = await mail('fin');
check('two emails: the person who asked, and the approver', c === 200 && sent.map((m) => m.to.join()).join(' ') === `${p('tolu')} ${p('ceo')}`, `${c} ${JSON.stringify(sent.map((m) => m.to))}`);
check('both give the reason, safely written', sent.every((m) => m.text.includes('Client pulled out') && m.html.includes('&lt;b&gt;') && m.html.includes('Not paid')));
console.log(sent.map((m) => `     ${m.subject}\n     ${m.text.split('\n')[0]}`).join('\n'));
c = await mail('ceo'); check('only the person who declined can send them', c === 403 && !sent.length, c);
c = await mail('fin', { requested_by: p('ceo') }); check('one email when the asker is also the approver', sent.length === 1, sent.length);
console.log(failed ? `${failed} failed` : 'All passed');
process.exit(failed ? 1 : 0);
