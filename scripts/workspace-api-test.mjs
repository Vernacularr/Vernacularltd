// Runs api/workspace.js for real: the database rules from supabase/*.sql, a pretend phone and a pretend email service.
//   node scripts/workspace-api-test.mjs     (needs openssl, for the phone's https address)
import { createServer } from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { execFileSync } from 'node:child_process';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { as, db } from './workspace-local.mjs';

let n = 0, bad = 0;
const ok = (name, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)); } };
const read = async (req) => { const a = []; for await (const c of req) a.push(c); return Buffer.concat(a); };
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

// the parts of Supabase's web address the server file uses, on the in-memory test database
const supabase = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), path = u.pathname.replace('/rest/v1/', ''), b = JSON.parse((await read(req)).toString() || 'null');
  const eq = (k) => u.searchParams.get(k)?.replace(/^eq\./, '');
  try {
    let out = null;
    if (path.startsWith('rpc/')) {
      const fn = path.slice(4), who = /^Bearer (.+@.+)$/.exec(req.headers.authorization || '')?.[1];
      if (who) out = await as(who, fn, b);
      else if (req.headers.apikey !== 'server-key') throw new Error('refused');
      else out = (await db.query(`select public.${fn}(${Object.keys(b).map((k, i) => `${k} := $${i + 1}`)}) o`, Object.values(b))).rows[0].o;
    } else if (req.headers.apikey !== 'server-key') throw new Error('refused');
    else if (path === 'ws_secrets' && req.method === 'GET') out = (await db.query('select key, value from ws_secrets where $1::text is null or key = $1', [eq('key') ?? null])).rows;
    else if (path === 'ws_secrets') for (const r of b) await db.query('insert into ws_secrets values ($1, $2) on conflict do nothing', [r.key, r.value]);
    else if (path === 'ws_push' && req.method === 'DELETE') await db.query('delete from ws_push where endpoint = $1', [eq('endpoint')]);
    else throw new Error(`unexpected ${req.method} ${path}`);
    res.end(out === null ? '' : JSON.stringify(out));
  } catch (e) { res.writeHead(400).end(JSON.stringify({ message: e.message })); }
});

// the pretend phone
const dir = mkdtempSync(join(tmpdir(), 'ws-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', join(dir, 'k'), '-out', join(dir, 'c')], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const got = [];
const phone = https.createServer({ key: readFileSync(join(dir, 'k')), cert: readFileSync(join(dir, 'c')) }, async (req, res) => {
  got.push({ path: req.url, head: req.headers, size: (await read(req)).length });
  res.writeHead(req.url === '/gone' ? 410 : 201).end();
});
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // this test only: the phone's certificate is our own
// the server only alerts public addresses, so the pretend phone has a public-looking name that leads here
const at = `https://phone.example:${await listen(phone)}`, find = dns.lookup;
dns.promises.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
dns.lookup = (h, o, cb) => (h === 'phone.example' ? find('127.0.0.1', o, cb) : find(h, o, cb));
process.env.SUPABASE_URL = `http://127.0.0.1:${await listen(supabase)}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-key';
process.env.RESEND_API_KEY = 'pretend';
const emails = [], real = globalThis.fetch;
let mailFails = false;
globalThis.fetch = (u, o) => {
  if (new URL(u).hostname === 'rtc.live.cloudflare.com') return Promise.resolve(new Response(JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] }, { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' }] }), { status: 201 }));
  if (new URL(u).hostname !== 'api.resend.com') return real(u, o);
  emails.push(JSON.parse(o.body));
  return Promise.resolve(new Response('{}', { status: mailFails ? 500 : 200 }));
};

const { default: handler } = await import('../api/workspace.js');
const call = async (body, headers = {}, method = 'POST') => {
  const r = { code: 200, setHeader() {}, status(c) { r.code = c; return r; }, json(v) { r.body = v; return r; } };
  await handler({ method, headers, body }, r);
  return r;
};
const V = (x) => `${x}@vernacularltd.com`;
const key = (await db.query("select value from ws_secrets where key = 'job_key'")).rows[0].value, sign = { 'x-workspace-key': key };

ok('only POST', (await call({}, {}, 'GET')).code === 405);
ok('no key is refused', (await call({ job: 'mail' })).code === 401);
ok('a wrong key is refused', (await call({ job: 'setup' }, { 'x-workspace-key': 'x'.repeat(key.length) })).code === 401);
ok('an unknown job', (await call({ job: 'zzz' }, sign)).code === 400);
ok('setup makes the alert keys', (await call({ job: 'setup' }, sign)).code === 200);
const pub = async () => (await as(V('chris'), 'ws_boot')).push, was = await pub();
await call({ job: 'setup' }, sign);
ok('once only', was?.length > 60 && await pub() === was, was);

const device = async (who, path) => {
  const e = createECDH('prime256v1');
  e.generateKeys();
  await as(who, 'ws_push_save', { p: { endpoint: at + path, keys: { p256dh: e.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } } });
};
await device(V('ifeoma'), '/ife');
await device(V('ifeoma'), '/gone');
await as(V('ifeoma'), 'ws_status', { p_status: 'in' });
const dm = await as(V('chris'), 'ws_dm', { p_email: V('ifeoma') }), id = crypto.randomUUID();
await as(V('chris'), 'ws_send', { p_id: id, p_group: dm, p_body: 'Are you coming?' });
const r = await call({ job: 'message', id }, sign);
ok('a message reaches the phone', r.body.done === 1 && got.some((x) => x.path === '/ife' && x.size > 50), r.body);
ok('signed and locked', got[0]?.head['content-encoding'] === 'aes128gcm' && /vapid/i.test(got[0]?.head.authorization || ''), got[0]?.head);
ok('a removed device is forgotten', (await db.query('select endpoint from ws_push')).rows.map((x) => x.endpoint).join() === `${at}/ife`);
for (const job of ['ring', 'reach', 'added']) ok(`${job} alert`, (await call({ job, group: dm, to: [V('ifeoma')], by: V('chris') }, sign)).body.done === 1);
ok('every alert asks for delivery now', got.every((x) => x.head.urgency === 'high') && got.some((x) => x.head.ttl === '45'));

await as(V('ifeoma'), 'ws_status', { p_status: 'off' });
await db.query("update ws_alerts set created_at = now() - interval '31 minutes'");
mailFails = true;
await call({ job: 'mail' }, sign);
mailFails = false;
ok('tries again after a failed email', (await call({ job: 'mail' }, sign)).code === 200 && emails.length === 2, emails.length);
ok('the email', [emails[1]?.to].flat().join() === V('ifeoma') && emails[1].html.includes('Are you coming?') && /Christopher/.test(emails[1].subject + emails[1].html), emails[1]?.subject);
await call({ job: 'mail' }, sign);
ok('never twice', emails.length === 2, emails.length);

// 2-minute Holler email alert
await as(V('chris'), 'ws_holler_join', { p_group: dm });
await db.query("update ws_holler_rings set created_at = now() - interval '2 minutes 10 seconds'");
const hr = await call({ job: 'holler_mail' }, sign);
ok('holler email sent after 2 mins if not joined', hr.code === 200 && hr.body.done === 1 && emails.length === 3 && /hollering/i.test(emails[2].subject) && emails[2].html.includes('Join the Holler'), emails[2]?.subject);
await call({ job: 'holler_mail' }, sign);
ok('holler email never sent twice', emails.length === 3, emails.length);

// 5-minute unseen @mention email fallback
await as(V('chris'), 'ws_mention_ping', { p_to: V('ifeoma'), p_type: 'hq', p_target: 'hq', p_title: 'Vernacular HQ', p_text: 'Please review the Q1 plan @Ifeoma Nwosu' });
await db.query("update ws_mention_alerts set created_at = now() - interval '5 minutes 10 seconds'");
const mr = await call({ job: 'mention_mail' }, sign);
ok('unseen @mention email sent after 5 mins via Resend', mr.code === 200 && mr.body.done === 1 && emails.length === 4 && /tagged you/i.test(emails[3].subject) && emails[3].html.includes('Please review the Q1 plan') && emails[3].html.includes('after 5 minutes'), emails[3]?.subject);
await call({ job: 'mention_mail' }, sign);
ok('unseen @mention email never sent twice', emails.length === 4, emails.length);

// Live .ics calendar feed (GET ?action=ics&token=...)
const chrisInt = await as(V('chris'), 'ws_integrations_list');
await as(V('chris'), 'ws_holler_schedule_save', { p: { title: 'Weekly Creative Standup', starts_at: new Date(Date.now() + 2 * 3600e3).toISOString(), duration_mins: 30, invitees: [V('ifeoma')], open_to_team: true } });
let icsStatus = 0, icsBody = '', icsType = '';
const icsRes = { setHeader(k, v) { if (k.toLowerCase() === 'content-type') icsType = v; }, status(c) { icsStatus = c; return icsRes; }, send(t) { icsBody = String(t); return icsRes; } };
await handler({ method: 'GET', query: { action: 'ics', token: chrisInt.ical_token }, headers: {} }, icsRes);
ok('GET ?action=ics returns valid RFC 5545 VCALENDAR with scheduled Holler',
  icsStatus === 200 && /text\/calendar/i.test(icsType) && icsBody.includes('BEGIN:VCALENDAR') && icsBody.includes('Weekly Creative Standup'), icsStatus);

// Busy-group catch-up digest email
const dg = await as(V('chris'), 'ws_group_save', { p_id: null, p: { name: 'Digest Room', client: 'Studio', services: ['Chorus'], who: [V('chris'), V('ifeoma')], role: 'Lead' } });
await db.query("update ws_members set last_read = now() - interval '4 hours', last_digest_at = null where group_id = $1 and email = $2", [dg, V('ifeoma')]);
for (let i = 1; i <= 5; i++) {
  await as(V('chris'), 'ws_send', { p_id: crypto.randomUUID(), p_group: dg, p_body: `Update #${i} in group` });
}
await db.query("update ws_messages set created_at = now() - interval '2 hours 30 minutes' where group_id = $1", [dg]);
const dr = await call({ job: 'group_digest' }, sign);
ok('busy-group catch-up digest email sent after 5+ messages aged >= 2h',
  dr.code === 200 && dr.body.done === 1 && emails.length === 5 && /5 new messages in Digest Room/i.test(emails[4].subject) && emails[4].html.includes('Catch up in Digest Room'), emails[4]?.subject);
await call({ job: 'group_digest' }, sign);
ok('group digest email never sent twice', emails.length === 5, emails.length);

// Link preview endpoint
ok('preview needs sign-in', (await call({ action: 'preview', url: 'https://docs.google.com/document/d/abc123/edit' })).code === 401);
const prBad = await call({ action: 'preview', url: 'http://127.0.0.1:8080/secret' }, { authorization: `Bearer ${V('chris')}` });
ok('preview blocks private/non-https hosts', prBad.code === 400, prBad);

ok('call details need a sign-in', (await call({ action: 'ice' })).code === 401);
const ada = { authorization: `Bearer ${V('ada')}` };
ok('and the workspace', (await call({ action: 'ice' }, ada)).body.iceServers?.length > 0);
process.env.CLOUDFLARE_TURN_KEY_ID = 'id'; process.env.CLOUDFLARE_TURN_TOKEN = 'token';
const relay = (await call({ action: 'ice' }, ada)).body.iceServers;
ok('with the Cloudflare keys, the relay too', relay.length === 2 && relay[1].credential === 'c' && relay[1].urls.length === 2 && !JSON.stringify(relay).includes(':53'), relay);
await db.query('update team_access set can_workspace = false where email = $1', [V('ada')]);
ok('not without the tick', (await call({ action: 'ice' }, ada)).code === 401);

console.log(`${n - bad} of ${n} server checks passed`);
process.exit(bad ? 1 : 0);
