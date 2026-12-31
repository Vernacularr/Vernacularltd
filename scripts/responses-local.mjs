// The private responses page on an in-memory copy, with made-up people. Nothing here touches the live database or sends email.
// node scripts/responses-local.mjs  then open http://localhost:5276/responses and type viewer@example.com.
// scripts/responses-access-test.mjs uses the same copy.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { MONTH13 } from '../src/team/demo-13th-month.js';

process.env.SUPABASE_URL = 'https://db.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';

export const db = new PGlite();
const sql = (f) => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8').replace(/create extension[^;]*;/gi, '');
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage;
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table auth.users (id uuid default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, owner uuid);`);
for (const f of ['schema.sql', 'finance.sql', 'team-access.sql', 'responses.sql', 'responses.sql']) await db.exec(sql(f)); // twice: safe to run again
await db.query("insert into team_access (email, is_admin) values ('admin@example.com', true), ('staff@example.com', false)");
await db.query("insert into response_viewers (email, campaign, added_by) values ('viewer@example.com', '13th Month challenge', 'admin@example.com')");
export const add = async (r) => (await db.query(`insert into enquiries (created_at, kind, status, name, email, phone, handle, platform, followers, content_type, page, tags, fields, assigned_to)
  values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
[r.created_at || new Date().toISOString(), r.kind || 'creator', r.status || 'new', r.name, r.email, r.phone, r.handle, r.platform, r.followers, r.content_type, r.page, r.tags || [], JSON.stringify(r.fields || []), r.assigned_to || null])).rows[0].id;
for (const r of MONTH13) await add(r);

// the database, as the server sees it
const real = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (!u.startsWith('https://db.test/rest/v1/rpc/')) return real(url, init);
  const args = JSON.parse(init.body), keys = Object.keys(args);
  try {
    const out = await db.transaction(async (tx) => {
      await tx.exec('set local role service_role');
      await tx.query("select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
      return (await tx.query(`select public.${u.split('/').pop()}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`, keys.map((k) => args[k]))).rows[0].v;
    });
    return new Response(out === '' || out == null ? '' : JSON.stringify(out));
  } catch (e) { return new Response(JSON.stringify({ code: e.code, message: e.message }), { status: 400 }); }
};
export const { default: handler } = await import('../api/responses.js');

const serving = import.meta.url === pathToFileURL(process.argv[1]).href;
if (serving) {
  const { createServer } = await import('vite');
  const api = {
    name: 'responses-api',
    configureServer(s) {
      s.middlewares.use('/api/responses', async (req, res) => {
        let body = '';
        for await (const c of req) body += c;
        try { req.body = JSON.parse(body); } catch { req.body = null; }
        res.status = (c) => { res.statusCode = c; return res; };
        res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
        await handler(req, res);
      });
    },
  };
  await (await createServer({ plugins: [api], server: { port: 5276, strictPort: true } })).listen();
  console.log('Open http://localhost:5276/responses and type viewer@example.com');
}
