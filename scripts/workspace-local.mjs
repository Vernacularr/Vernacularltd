// The team workspace on this computer only, for trying and testing it: the real database rules from
// supabase/*.sql in an in-memory Postgres, with sample people. Nothing here touches the live database.
//   node scripts/workspace-local.mjs     then open  /team?view=workspace&as=ada@vernacularltd.com  on the dev server
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { fetchLinkPreview } from '../api/workspace.js';

const db = new PGlite();
const sql = (f) => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
export const PEOPLE = [
  ['chris', 'Christopher Oladejo', true, true], ['ifeoma', 'Ifeoma Nwosu', false, true], ['tunde', 'Tunde Adeyemi'], ['zainab', 'Zainab Musa'],
  ['samuel', 'Samuel Obiora'], ['kemi', 'Kemi Bello'], ['tolu', 'Tolu Bakare'], ['ada', 'Ada Obi'],
];

// the parts of Supabase these files expect to find
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; create schema realtime; create schema net; create schema cron;
  grant usage on schema auth, storage, realtime to authenticated, service_role, anon;
  create table auth.users (id uuid default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text);
  alter table storage.objects enable row level security;
  grant select, insert on storage.objects to authenticated;
  create table realtime.messages (id bigint generated always as identity, topic text, event text, payload jsonb);
  alter table realtime.messages enable row level security;
  grant select, insert on realtime.messages to authenticated;
  create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql security definer as $$
    insert into realtime.messages (topic, event, payload) values (topic, event, payload) $$;
  create table net.sent (id bigint generated always as identity, body jsonb, headers jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql security definer as $$
    insert into net.sent (body, headers) values (body, headers) returning id $$;
  create function cron.schedule(text, text, text) returns bigint language sql as $$ select 1::bigint $$;`);
const noExtensions = (s) => s.replace(/create extension[^;]*;/gi, '');
await db.exec(noExtensions(sql('schema.sql')));
await db.exec(`
  create table public.audit_log (id int);
  create table public.finance_access (email text, can_approve boolean, can_pay boolean);
  create function public.is_finance() returns boolean language sql as 'select false';
  create function public.finance_can(text) returns boolean language sql as 'select false';
  create function public.audit(text, text, text, text, text) returns void language sql as 'select';`);
await db.exec(noExtensions(sql('team-access.sql')));
await db.exec(`
  alter table public.team_access add column is_line_manager boolean not null default false;
  create function public.is_line_manager(p_email text default null) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.team_access t where t.email = lower(coalesce(p_email, public.current_email())) and t.is_line_manager) $$;`);
for (const [who, name, admin, manager] of PEOPLE) {
  const email = `${who}@vernacularltd.com`;
  await db.query(`insert into public.team_access (email, is_admin, is_line_manager) values ($1, $2, $3)
    on conflict (email) do update set is_line_manager = excluded.is_line_manager`, [email, !!admin, !!manager]);
  await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2)', [email, { full_name: name }]);
}
await db.exec(noExtensions(sql('workspace.sql')));
await db.exec(noExtensions(sql('workspace.sql'))); // it must be safe to run twice
export const startedWith = (await db.query('select (select count(*)::int from ws_people) people, (select count(*)::int from ws_members) members')).rows[0];
await db.exec('update public.team_access set can_workspace = true'); // off for everyone until an admin ticks it

const open = new Set();
// LAG=1 makes live updates arrive as late and unevenly as on the real service (measured: 0.3 to 0.6 seconds), still in order
const lag = !!process.env.LAG;
function write(c, m) {
  const out = `data: ${JSON.stringify(m)}\n\n`;
  if (!lag) return c.res.write(out);
  c.next = Math.max(c.next || 0, Date.now() + 150 + Math.random() * 500);
  return setTimeout(() => c.res.write(out), c.next - Date.now());
}
const files = new Map();
let last = 0;
async function flush() {
  const { rows } = await db.query('select * from realtime.messages where id > $1 order by id', [last]);
  for (const r of rows) {
    last = r.id;
    for (const c of open) if (c.topic === r.topic) write(c, { event: r.event, payload: r.payload });
  }
}
// runs one function exactly as a signed-in person would
export async function as(email, fn, args = {}) {
  if (!/^ws_\w+$/.test(fn)) throw new Error('No such function');
  const keys = Object.keys(args);
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', email, app_metadata: { provider: 'google' } })]);
    await tx.exec('set local role authenticated');
    const { rows } = await tx.query(`select public.${fn}(${keys.map((k, i) => `${k.replace(/\W/g, '')} := $${i + 1}`).join(', ')}) as out`, keys.map((k) => args[k]));
    return rows[0].out;
  });
}
export { db, flush };

const read = (req) => new Promise((ok) => { const a = []; req.on('data', (d) => a.push(d)); req.on('end', () => ok(Buffer.concat(a))); });
export const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const email = u.searchParams.get('as') || '';
  for (const h of ['Origin', 'Headers', 'Methods']) res.setHeader(`Access-Control-Allow-${h}`, '*');
  const send = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v ?? null)); };
  if (req.method === 'OPTIONS') return res.end();
  try {
    if (u.pathname.startsWith('/rpc/')) {
      const out = await as(email, u.pathname.slice(5), JSON.parse((await read(req)).toString() || '{}'));
      await flush();
      return send(200, out);
    }
    if (u.pathname === '/events') {
      if (lag) await new Promise((r) => setTimeout(r, 200 + Math.random() * 400));
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(':\n\n');
      const c = { topic: u.searchParams.get('topic'), id: u.searchParams.get('id'), res };
      open.add(c);
      req.on('close', () => open.delete(c));
      return undefined;
    }
    if (u.pathname === '/cast') {
      const m = JSON.parse(await read(req));
      for (const c of open) if (c.topic === m.topic && c.id !== m.id) write(c, { event: m.event, payload: m.payload });
      return send(200);
    }
    if (u.pathname.startsWith('/file/')) {
      const key = decodeURIComponent(u.pathname.slice(6));
      if (req.method === 'PUT') {
        if (!await as(email, 'ws_in_text', { p: key.split('/')[0] })) return send(403, { message: 'Not allowed' });
        files.set(key, [req.headers['content-type'], await read(req)]);
        return send(200);
      }
      if (req.method === 'DELETE') { files.delete(key); return send(200); }
      const f = files.get(key);
      if (!f) return send(404);
      const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      const end = r && r[2] ? +r[2] : f[1].length - 1;
      res.writeHead(r ? 206 : 200, { 'Content-Type': f[0] || 'application/octet-stream', 'Accept-Ranges': 'bytes', ...(r && { 'Content-Range': `bytes ${r[1]}-${end}/${f[1].length}` }) });
      return res.end(r ? f[1].subarray(+r[1], end + 1) : f[1]);
    }
    if (u.pathname === '/preview') {
      await as(email, 'ws_beat');
      const body = JSON.parse((await read(req)).toString() || '{}');
      const meta = await fetchLinkPreview(body.url);
      return meta ? send(200, meta) : send(400, { message: 'Invalid link' });
    }
    if (u.pathname === '/sql') { const { rows } = await db.query((await read(req)).toString()); await flush(); return send(200, rows); }
    return send(404);
  } catch (e) { return send(400, { message: e.message }); }
});
if (process.argv[1]?.endsWith('workspace-local.mjs')) server.listen(5199, '127.0.0.1', () => console.log('Workspace test server on http://127.0.0.1:5199'));
