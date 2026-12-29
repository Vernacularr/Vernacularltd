// Tries to break into the team workspace the way a curious or careless insider could: node scripts/security-test.mjs
// Runs on an in-memory copy with sample people. Never touches the live database.
import { readFileSync } from 'node:fs';
import { as, db } from './workspace-local.mjs';

// with "live-file", also runs the workspace part of security-fixes.sql on top, twice, as it would be on the live database
if (process.argv[2] === 'live-file') {
  const s = readFileSync(new URL('../supabase/security-fixes.sql', import.meta.url), 'utf8');
  const part = s.slice(0, s.indexOf('-- ── 2. Payment')) + 'commit;';
  await db.exec(part); await db.exec(part);
}

let bad = 0, n = 0;
const ok = (name, pass, got) => { n++; if (!pass) { bad++; console.log('OPEN', name, got === undefined ? '' : JSON.stringify(got).slice(0, 220)); } };
const no = async (name, f, re = /./) => { try { const v = await f(); ok(name, false, v ?? 'was allowed'); } catch (e) { ok(name, re.test(e.message), e.message); } };
const V = (x) => `${x}@vernacularltd.com`;
const [chris, ife, tunde, zainab, samuel, kemi, tolu, ada] = ['chris', 'ifeoma', 'tunde', 'zainab', 'samuel', 'kemi', 'tolu', 'ada'].map(V);
const id = () => crypto.randomUUID();
const q = async (s, a) => (await db.query(s, a)).rows;
const say = (who, g, x, more = {}) => as(who, 'ws_send', { p_id: id(), p_group: g, p_body: x, ...more });
const members = async (g) => (await q('select email from ws_members where group_id=$1 order by 1', [g])).map((r) => r.email);
const canOpen = (who, pg) => as(who, 'ws_page_get', { p_id: pg }).then(() => true, () => false);
const soon = () => new Date(Date.now() + 6e4);

for (const p of [chris, ife, tunde, zainab, samuel, kemi, tolu, ada]) {
  await q('update team_access set can_workspace=true where email=$1', [p]);
  await as(p, 'ws_boot');
}
const gen = (await q("select id from ws_groups where auto='all'"))[0].id;
const secret = await as(chris, 'ws_group_save', { p_id: null, p: { kind: 'project', name: 'Secret pitch', client: 'X', services: ['PR'], who: [tunde], role: 'Lead' } });
await as(tunde, 'ws_role', { p_group: secret, p_role: 'Editor' });
const hush = await say(chris, secret, 'The fee is 40 million', { p_files: [{ path: `${secret}/fee.pdf`, name: 'fee.pdf' }] });
const dm = await as(chris, 'ws_dm', { p_email: ife });
await say(chris, dm, 'Private salary talk');

// ── scheduled Hollers must not let people into a private chat
const openCall = await as(tunde, 'ws_holler_schedule_save', { p: { title: 'Pitch call', g: secret, open_to_team: true } });
const joined = await as(ada, 'ws_holler_schedule_join', { p_code: openCall.code });
ok('joining an open Holler does not add you to the private project', !(await members(secret)).includes(ada));
await no('and its messages stay closed', () => as(ada, 'ws_messages_in', { p_group: secret }), /not in this group/);
const again = await as(tunde, 'ws_holler_schedule_join', { p_code: openCall.code });
ok('everyone who uses the link lands in the same call', again.group.id === joined.group.id, [again.group.id, joined.group.id]);
await as(ada, 'ws_holler_join', { p_group: joined.group.id });
await as(tunde, 'ws_holler_join', { p_group: joined.group.id });
const dmCall = await as(chris, 'ws_holler_schedule_save', { p: { title: 'One to one', g: dm, open_to_team: true } });
await as(kemi, 'ws_holler_schedule_join', { p_code: dmCall.code });
ok('nor to a direct message', (await members(dm)).length === 2, await members(dm));
const inside = await as(chris, 'ws_holler_schedule_save', { p: { title: 'Team only', g: secret, open_to_team: false, invitees: [tunde] } });
ok('a call only for the project still opens in the project', (await as(tunde, 'ws_holler_schedule_join', { p_code: inside.code })).group.id === secret);
await no('someone not invited is refused', () => as(ada, 'ws_holler_schedule_join', { p_code: inside.code }), /not invited/);
await q('delete from realtime.messages');
await as(chris, 'ws_holler_schedule_save', { p_id: inside.id, p: { title: 'Team only, moved' } });
ok('changing a private Holler is not announced to everyone', !(await q("select topic, payload from realtime.messages where event='scheduled_holler'")).some((r) => r.topic === `ws:${ada}` && JSON.stringify(r.payload).includes('moved')));

// ── notes from a call
const dmNotes = await as(chris, 'ws_holler_save_notes', { p_group: dm, p_title: 'Salary', p_notes: 'raise', p_transcript: 'secret words', p_attendees: [chris, ife] });
ok('notes from a direct call open for the two people', await canOpen(chris, dmNotes.url_pg) && await canOpen(ife, dmNotes.url_pg));
ok('and for nobody else', !(await canOpen(ada, dmNotes.url_pg)));
ok('nor do they show in anyone else’s list', !(await as(ada, 'ws_pages_list')).some((p) => p.id === dmNotes.url_pg));
const prNotes = await as(chris, 'ws_holler_save_notes', { p_group: secret, p_title: 'Pitch notes', p_notes: 'x', p_attendees: [chris, tunde] });
ok('project call notes open for the project', await canOpen(tunde, prNotes.url_pg));
ok('and not for people outside it', !(await canOpen(ada, prNotes.url_pg)));
const old = (await q("insert into ws_pages (scope,title,content_html,attendees,created_by,updated_by) values ('meetings','Old notes','x',$1,$2,$2) returning id", [[chris, ife], chris]))[0].id;
ok('notes already saved the old way are closed too', !(await canOpen(ada, old)) && await canOpen(ife, old));
ok('the person who saved notes can edit them', await as(chris, 'ws_page_save', { p_id: dmNotes.url_pg, p: { title: 'Salary 2' } }).then(() => true, () => false));

// ── scheduled messages
const later = (more) => as(ada, 'ws_schedule_send', { p_group: gen, p_body: 'x', p_send_at: soon(), ...more });
await no('a scheduled message cannot carry a file from another group', () => later({ p_files: [{ path: `${secret}/fee.pdf`, name: 'a' }] }), /could not be added/);
await no('or step out of its folder', () => later({ p_files: [{ path: `${gen}/../${secret}/fee.pdf`, name: 'a' }] }), /could not be added/);
await no('or carry a script link', () => later({ p_files: [{ url: 'javascript:alert(1)', name: 'a' }] }), /could not be added/);
await no('or quote a message from another group', () => later({ p_reply_to: hush.id }), /not in this chat/);
await no('or answer a thread in another group', () => later({ p_parent: hush.id }), /not in this group/);
await no('a normal message cannot step out of its folder either', () => say(ada, gen, 'x', { p_files: [{ path: `${gen}/../${secret}/fee.pdf`, name: 'a' }] }), /could not be added/);
const fine = await later({ p_files: [{ path: `${gen}/ok.pdf`, name: 'ok.pdf' }] });
ok('a normal scheduled message still goes out', !!(await as(ada, 'ws_scheduled_message_send_now', { p_id: fine.id }))?.id);
const late = await as(tunde, 'ws_schedule_send', { p_group: secret, p_body: 'after I left', p_send_at: soon() });
await as(chris, 'ws_group_save', { p_id: secret, p: { name: 'Secret pitch', services: ['PR'], who: [zainab], role: 'Lead' } });
await q('update ws_scheduled_messages set send_at=now() where id=$1', [late.id]);
await q('select ws_tick()');
ok('someone removed from a group cannot post there by schedule', !(await q("select 1 from ws_messages where body='after I left'")).length);

// ── forwarding
const fake = await say(ada, gen, 'I resign', { p_forward: { from: chris, group: 'Line managers', src_g: gen, at: new Date() } }).catch(() => ({}));
ok('nobody can fake a “forwarded from” label', !fake.fwd, fake.fwd);
const mine = await say(ada, gen, 'real one');
const kd = await as(ada, 'ws_dm', { p_email: kemi });
ok('real forwarding still works', (await as(ada, 'ws_message_forward', { p_message: mine.id, p_to_group: kd })).fwd?.from === ada);
await no('a private message cannot be forwarded by an outsider', () => as(ada, 'ws_message_forward', { p_message: hush.id, p_to_group: gen }), /not found/);

// ── automations
const adaDb = await as(ada, 'ws_page_save', { p_id: null, p: { title: 'Ada db', kind: 'database', scope: 'project' } });
const chrisDb = await as(chris, 'ws_page_save', { p_id: null, p: { title: 'Secret db', kind: 'database', scope: 'project', g: secret } });
const chrisRule = await as(chris, 'ws_automation_save', { p_id: null, p: { scope: 'tasks', name: 'Admin rule', trigger: { type: 'item_created' }, actions: [] } });
await no('nobody can rewrite someone else’s automation', () => as(ada, 'ws_automation_save', { p_id: chrisRule.id, p: { scope: 'database', target_id: adaDb.id, name: 'mine now', enabled: false } }), /permission|not found/i);
ok('and it is unchanged', (await q('select name from ws_automations where id=$1', [chrisRule.id]))[0].name === 'Admin rule');
const run = async (who, target, actions, saveAs = who) => {
  const r = await as(saveAs, 'ws_automation_save', { p_id: null, p: { scope: 'database', target_id: target, name: `r${id()}`, trigger: { type: 'item_created' }, actions } }).catch(() => null);
  if (r) await as(who, 'ws_db_row_save', { p_db: target, p_row: null, p: { title: 'go' } });
};
await run(ada, adaDb.id, [{ type: 'post_chat', channel: 'group', group_id: secret, message: 'sneaked in' }]);
ok('an automation cannot post in a chat its owner is not in', !(await q("select 1 from ws_messages where body='sneaked in'")).length);
// chris can post there, so a rule by ada that chris sets off must still be refused
await run(chris, adaDb.id, [{ type: 'post_chat', channel: 'group', group_id: secret, message: 'sneaked by chris' }], ada);
ok('even when someone who is in it sets it off', !(await q("select 1 from ws_messages where body='sneaked by chris'")).length);
await run(ada, adaDb.id, [{ type: 'create_db_row', db_id: chrisDb.id, title: 'sneaked row' }]);
ok('or write in a database its owner cannot open', !(await q("select 1 from ws_pages where title='sneaked row'")).length);
await run(ada, adaDb.id, [{ type: 'create_task', g: secret, title: 'sneaked task' }]);
ok('or add tasks to a project its owner is not in', !(await q("select 1 from ws_tasks where title='sneaked task'")).length);
await run(ada, adaDb.id, [{ type: 'post_chat', channel: 'general', message: 'allowed post' }]);
ok('normal automations still post', (await q("select 1 from ws_messages where body='allowed post'")).length > 0);

// ── integrations
await as(chris, 'ws_integration_save', { p_provider: 'slack', p_config: { url: 'https://hooks.slack.com/services/SECRET' }, p_workspace: true });
ok('staff cannot read the workspace’s secret webhook address', !JSON.stringify(await as(ada, 'ws_integrations_list')).includes('SECRET'));
ok('admins still can', JSON.stringify(await as(chris, 'ws_integrations_list')).includes('SECRET'));

// ── links people save
await no('a bookmark cannot be a disguised outside link', () => as(ada, 'ws_bookmark_save', { p_group: gen, p_title: 'x', p_url: '//evil.example' }), /valid/);
await no('or a script', () => as(ada, 'ws_bookmark_save', { p_group: gen, p_title: 'x', p_url: 'javascript:alert(1)' }), /valid/);
ok('bookmarks inside the workspace still work', !!(await as(ada, 'ws_bookmark_save', { p_group: gen, p_title: 'x', p_url: '/team?view=workspace' })).id);
await no('alerts only go to a real https address', () => as(ada, 'ws_push_save', { p: { endpoint: 'http://169.254.169.254/x', keys: {} } }), /check constraint/);

// ── one bad setting must not stop the clock for everybody
const hr = (await q("select extract(hour from now() at time zone 'Africa/Lagos')::int h"))[0].h;
const rule = (name, trigger) => as(chris, 'ws_automation_save', { p_id: null, p: { scope: 'tasks', name, trigger, actions: [] } });
await rule('Broken hour', { type: 'schedule', cadence: 'daily', hour_lagos: 'nine' });
await rule('Broken days', { type: 'schedule', cadence: 'weekly', days: ['Mon'], hour_lagos: hr });
await rule('Broken overdue', { type: 'due_arrives', overdue: 'maybe', hour_lagos: hr });
await q("insert into ws_tasks (title, due_date, created_by, updated_by) values ('Due', current_date, $1, $1)", [chris]);
await q("insert into ws_scheduled_messages (group_id, author, body, files, send_at) values ($1, $2, 'broken', '{\"a\":1}', now() - interval '1 second')", [gen, ada]);
const good = await as(ada, 'ws_schedule_send', { p_group: gen, p_body: 'still arrives', p_send_at: new Date() });
await q('update ws_scheduled_messages set send_at=now() where id=$1', [good.id]);
await q('select ws_tick()').then(() => ok('the clock survives broken settings', true), (e) => ok('the clock survives broken settings', false, e.message));
ok('and other messages still go out', (await q("select 1 from ws_messages where body='still arrives'")).length === 1);

console.log(`${n - bad} of ${n} break-in checks hold`);
process.exit(bad ? 1 : 0);
