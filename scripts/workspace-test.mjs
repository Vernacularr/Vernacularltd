// Checks the team workspace's database rules: node scripts/workspace-test.mjs
import { as, db, startedWith } from './workspace-local.mjs';

let bad = 0, n = 0;
const ok = (name, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)); } };
const no = async (name, p, re) => { try { const v = await p; ok(name, false, v ?? 'was allowed'); } catch (e) { ok(name, re.test(e.message), e.message); } };
const V = (x) => `${x}@vernacularltd.com`;
const [chris, ife, tunde, zainab, samuel, kemi, tolu, ada] = ['chris', 'ifeoma', 'tunde', 'zainab', 'samuel', 'kemi', 'tolu', 'ada'].map(V);
const id = () => crypto.randomUUID();
const q = async (s, a) => (await db.query(s, a)).rows;
const say = (who, g, x, more = {}) => as(who, 'ws_send', { p_id: more.id || id(), p_group: g, p_body: x, ...(more.p && { p_parent: more.p }), ...(more.urgent && { p_urgent: true }), ...(more.files && { p_files: more.files }) });
const boot = (who) => as(who, 'ws_boot');
const list = async (who, g, a = {}) => (await as(who, 'ws_messages_in', { p_group: g, ...a })).list;

// ── getting in
ok('nobody has it to begin with', startedWith.people === 0 && startedWith.members === 0, startedWith);
await no('a stranger is refused', as('someone@gmail.com', 'ws_boot'), /not on the team/);
await no('tables are closed to the browser', db.transaction(async (t) => { await t.exec('set local role authenticated'); return t.query('select * from public.ws_messages'); }), /permission denied/);
await no('secrets are closed', db.transaction(async (t) => { await t.exec('set local role authenticated'); return t.query('select * from public.ws_secrets'); }), /permission denied/);
for (const f of ['ws_tick()', 'ws_job_mail()', "ws_tell('{a}','x','{}')", "ws_set_status('x','in',false,false,now())", 'ws_managers()', "ws_job('{}')", "ws_sync_person('x')"]) {
  await no(`${f} is closed to the browser`, db.transaction(async (t) => { await t.exec('set local role authenticated'); return t.query(`select public.${f}`); }), /permission denied/);
}
await no('anonymous visitors get nothing', db.transaction(async (t) => { await t.exec('set local role anon'); return t.query('select public.ws_boot()'); }), /permission denied/);
let b = await boot(chris);
ok('admin and manager flags', b.admin && b.manager && b.history && b.people.length === 8, b.people.length);
const gen = b.groups.find((g) => g.auto === 'all').id, lm = b.groups.find((g) => g.auto === 'managers').id;
ok('General has everyone', b.groups.find((g) => g.auto === 'all').who.length === 8);
ok('Line managers has only them', b.groups.find((g) => g.auto === 'managers').who.length === 2);
b = await boot(ada);
ok('others do not see Line managers', !b.groups.some((g) => g.id === lm) && !b.manager && !b.history);
await no('or its messages', list(ada, lm), /not in this group/);

// ── groups
const spec = { kind: 'project', name: 'Revoo launch', client: 'Revoo', services: ['Experiential'], who: [tunde, zainab, samuel, 'x@y.com'], role: 'Account lead' };
await no('only line managers create groups', as(ada, 'ws_group_save', { p_id: null, p: spec }), /Only line managers/);
await no('a project needs a service', as(chris, 'ws_group_save', { p_id: null, p: { ...spec, services: [] } }), /service/);
const rev = await as(chris, 'ws_group_save', { p_id: null, p: spec });
await no('no two groups with one name', as(chris, 'ws_group_save', { p_id: null, p: { ...spec, name: 'revoo LAUNCH' } }), /already a group/);
let m = await list(chris, rev);
ok('created note', m[0].x === `@[${chris}] created this group and added @[${samuel}], @[${tunde}] and @[${zainab}].`, m[0].x);
ok('people off the team are ignored', (await boot(chris)).groups.find((g) => g.id === rev).who.length === 4);
await no('choose a role first', say(tunde, rev, 'hi'), /Choose your role/);
for (const [p, r] of [[tunde, 'Video editor'], [zainab, 'Copywriter'], [samuel, 'Photographer']]) await as(p, 'ws_role', { p_group: rev, p_role: r });
await no('outsiders cannot read', list(ada, rev), /not in this group/);
await no('outsiders cannot write', say(ada, rev, 'hi'), /not in this group/);
await no('outsiders cannot take a role', as(ada, 'ws_role', { p_group: rev, p_role: 'x' }), /not in this group/);
await no('a manager outside a group cannot close it', as(ife, 'ws_close', { p_group: rev, p_closed: true }), /not in this group/);

// ── messages
const a1 = await say(samuel, rev, `We are on site. @[${chris}] can you check?`);
const dup = await say(samuel, rev, 'again', { id: a1.id });
ok('sent twice is kept once', dup.x === a1.x);
ok('author is the person signed in', a1.u === samuel);
let al = (await q('select email from ws_alerts where message_id=$1 order by 1', [a1.id])).map((r) => r.email);
ok('a project message alerts everyone in it', al.join() === [chris, tunde, zainab].sort().join(), al);
const g1 = await say(tunde, gen, 'Lunch is here');
ok('General alerts everyone in the group', (await q('select * from ws_alerts where message_id=$1', [g1.id])).length === 7);
const g2 = await say(tunde, gen, 'Fire drill @all please');
ok('anyone can use @all', (await q('select everyone from ws_messages where id=$1', [g2.id]))[0].everyone === true && (await q('select * from ws_alerts where message_id=$1', [g2.id])).length === 7);
const g3 = await say(tunde, gen, `mail tunde@allison.com and @[${kemi}] and @[${'who@x.com'}]`);
const g3Row = (await q('select everyone, mentions from ws_messages where id=$1', [g3.id]))[0];
ok('an address is not @all', g3Row.everyone === false && g3Row.mentions.join() === kemi, g3Row);
await no('only managers mark urgent', say(tunde, rev, 'now!', { urgent: true }), /Only line managers/);
const ur = await say(chris, rev, 'Booth clear by 10:40', { urgent: true });
ok('urgent starts unseen', ur.urgent && ur.seen.length === 0);
await as(zainab, 'ws_read', { p_group: rev });
ok('opening the group shows it as seen', (await list(chris, rev)).find((x) => x.id === ur.id).seen.join() === zainab);
await no('empty messages are refused', say(chris, rev, '  \n '), /Write something/);
await no('a file must be in the group folder', say(chris, rev, '', { files: [{ path: `${gen}/x.png`, name: 'x' }] }), /could not be added/);
await no('a link must be https', say(chris, rev, '', { files: [{ url: 'javascript:alert(1)', name: 'x' }] }), /could not be added/);
await say(chris, rev, '', { files: [{ path: `${rev}/a.pdf`, name: 'Booth drawings.pdf', kind: 'pdf' }] });

// threads
const r1 = await say(chris, rev, 'Already have it', { p: a1.id });
al = (await q('select email from ws_alerts where message_id=$1 order by 1', [r1.id])).map((r) => r.email);
ok('a reply reaches the people in the thread', al.join() === samuel, al);
await no('no threads inside threads', say(chris, rev, 'x', { p: r1.id }), /thread/);
await no('no replies from another group', say(tunde, gen, 'x', { p: a1.id }), /thread/);
ok('threads come with the message', (await list(zainab, rev)).find((x) => x.id === a1.id).thr.length === 1);

// reactions, editing, deleting
await as(tunde, 'ws_react', { p_id: a1.id, p_emoji: '🔥' }); await as(zainab, 'ws_react', { p_id: a1.id, p_emoji: '🔥' });
ok('reactions', JSON.stringify((await list(chris, rev)).find((x) => x.id === a1.id).r) === JSON.stringify([['🔥', [tunde, zainab]]]));
await as(tunde, 'ws_react', { p_id: a1.id, p_emoji: '🔥' });
ok('and taking one back', (await list(chris, rev)).find((x) => x.id === a1.id).r[0][1].join() === zainab);
await no('outsiders cannot react', as(ada, 'ws_react', { p_id: a1.id, p_emoji: '🔥' }), /not here/);
await no('only your own messages can be edited', as(chris, 'ws_edit', { p_id: a1.id, p_body: 'nope' }), /your own/);
const ed = await as(samuel, 'ws_edit', { p_id: a1.id, p_body: `We are on site now. @[${chris}] can you check?` });
ok('editing updates body and sets edited timestamp', ed.x === `We are on site now. @[${chris}] can you check?` && !!ed.edited, ed);
ok('edited text is searchable', (await as(chris, 'ws_search', { p_q: 'site now' })).n === 1);
await no('cannot edit to empty without files', as(samuel, 'ws_edit', { p_id: a1.id, p_body: '   ' }), /Write something/);
const oldMsg = await say(tunde, rev, 'Older message');
await q("update ws_messages set created_at=now()-interval '61 minutes' where id=$1", [oldMsg.id]);
await no('cannot edit after 1 hour', as(tunde, 'ws_edit', { p_id: oldMsg.id, p_body: 'Too late' }), /1 hour/);
await as(tunde, 'ws_unsend', { p_id: oldMsg.id });
await no('only your own messages can go', as(chris, 'ws_unsend', { p_id: a1.id }), /your own/);
const gone = await say(tunde, rev, 'secret oops'); await as(tunde, 'ws_unsend', { p_id: gone.id });
ok('a deleted message is gone', !(await list(chris, rev)).some((x) => x.id === gone.id) && (await as(chris, 'ws_search', { p_q: 'oops' })).n === 0);

// ── direct chats
const dm = await as(chris, 'ws_dm', { p_email: tunde });
ok('one chat between two people', dm === await as(tunde, 'ws_dm', { p_email: chris }));
await no('nobody else can read it', list(ife, dm), /not in this group/);
await no('not with yourself', as(chris, 'ws_dm', { p_email: chris }), /not in the workspace/);
const d1 = await say(tunde, dm, 'Render is done'); const d2 = await say(tunde, dm, 'Link is in the group');
ok('unread count', (await boot(chris)).groups.find((g) => g.id === dm).tags === 2);

// ── Activity
let act = await as(chris, 'ws_activity');
const kinds = (a, done = false) => a.filter((x) => !!x.done === done).map((x) => x.kind).sort().join();
ok('waiting for me: two tags and one chat', kinds(act) === 'dm,tag' || kinds(act) === 'dm,tag,tag', act.map((x) => [x.kind, x.say.x, x.done]));
ok('a tag I answered in its thread is settled', act.find((x) => x.id === a1.id)?.done === 'You replied', act.find((x) => x.id === a1.id));
ok('a chat is one entry, the latest message', act.filter((x) => x.kind === 'dm').length === 1 && act.find((x) => x.kind === 'dm').id === d2.id);
await as(chris, 'ws_mark_done', { p_id: d2.id, p_on: true });
ok('Done', (await as(chris, 'ws_activity')).find((x) => x.id === d2.id).done === 'Marked done');
await as(chris, 'ws_mark_done', { p_id: d2.id, p_on: false });
await say(chris, dm, 'Thanks');
ok('answering a chat clears it', (await as(chris, 'ws_activity')).filter((x) => x.kind === 'dm').every((x) => x.done === 'You replied'));
act = await as(samuel, 'ws_activity');
ok('urgent first, then the reply', act[0].kind === 'urgent' && act.some((x) => x.kind === 'reply' && x.id === r1.id && x.on), act.map((x) => x.kind));
await as(samuel, 'ws_got', { p_id: ur.id });
ok('Got it', (await as(samuel, 'ws_activity')).find((x) => x.id === ur.id).done === 'Seen');

// ── search
await say(zainab, rev, 'Final Yoruba line: Ọjà ńlá, owó kékeré. Big market.');
ok('Yoruba without accents', (await as(chris, 'ws_search', { p_q: 'oja nla' })).n === 1);
ok('Yoruba with accents', (await as(chris, 'ws_search', { p_q: 'Ọjà' })).n === 1);
ok('file names', (await as(chris, 'ws_search', { p_q: 'drawings' })).n === 1);
ok('tagged names', (await as(chris, 'ws_search', { p_q: 'christopher check' })).n === 1);
ok('only groups I am in', (await as(ada, 'ws_search', { p_q: 'market' })).n === 0);
ok('by person', (await as(chris, 'ws_search', { p_q: 'booth', p_from: tunde })).n === 0);
ok('files page', (await as(chris, 'ws_files', { p_group: rev })).length === 1);
await no('files page is for members', as(ada, 'ws_files', { p_group: rev }), /not in this group/);

// ── closing
await no('only managers close', as(tunde, 'ws_close', { p_group: rev, p_closed: true }), /Only line managers/);
await as(chris, 'ws_close', { p_group: rev, p_closed: true });
await no('nobody can send', say(chris, rev, 'x'), /closed/);
await no('or react', as(tunde, 'ws_react', { p_id: a1.id, p_emoji: '🔥' }), /closed/);
ok('still searchable', (await as(tunde, 'ws_search', { p_q: 'market' })).n === 1);
ok('out of Activity', !(await as(samuel, 'ws_activity')).some((x) => x.g === rev));
await as(chris, 'ws_close', { p_group: gen, p_closed: true });
ok('General cannot be closed', (await boot(chris)).groups.find((g) => g.id === gen).closed === null);
await as(chris, 'ws_close', { p_group: rev, p_closed: false });
ok('reopened', (await boot(tunde)).groups.find((g) => g.id === rev).closed === null);

// editing people
await as(chris, 'ws_group_save', { p_id: rev, p: { ...spec, about: 'Launch', who: [zainab, samuel, tolu] } });
await no('someone removed is out', list(tunde, rev), /not in this group/);
ok('someone added is in', (await boot(tolu)).groups.some((g) => g.id === rev && !g.opened));
await no('only managers edit', as(zainab, 'ws_group_save', { p_id: rev, p: spec }), /Only line managers/);

// ── files and live channels
const folder = async (who, f) => db.transaction(async (t) => {
  await t.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', email: who, app_metadata: { provider: 'google' } })]);
  await t.exec('set local role authenticated'); await t.query("insert into storage.objects (bucket_id, name) values ('workspace', $1)", [f]); return true; });
ok('members upload', await folder(zainab, `${rev}/a.png`));
await no('outsiders cannot', folder(ada, `${rev}/a.png`), /row-level security/);
await no('nor outside a group folder', folder(zainab, 'loose.png'), /row-level security/);
const hears = async (who, topic) => db.transaction(async (t) => {
  await t.query("select set_config('request.jwt.claims', $1, true), set_config('realtime.topic', $2, true)", [JSON.stringify({ role: 'authenticated', email: who, app_metadata: { provider: 'google' } }), topic]);
  await t.exec('set local role authenticated'); return (await t.query('select count(*)::int c from realtime.messages')).rows[0].c > 0; });
ok('you hear your own channel', await hears(chris, `ws:${chris}`));
ok('not someone else’s', !await hears(ada, `ws:${chris}`));
ok('members hear a Holler', await hears(zainab, `holler:${rev}`));
ok('outsiders do not', !await hears(ada, `holler:${rev}`) && !await hears(ada, 'holler:x'));

// ── status, history
await as(tunde, 'ws_status', { p_status: 'in', p_site: true });
let p = (await boot(ada)).people.find((x) => x.e === tunde);
ok('everyone sees status', p.status === 'in' && p.site && p.day);
const day = (await q('select ws_today()::text d'))[0].d;
const hist = (who, e = null) => as(who, 'ws_history', { p_from: day, p_to: day, p_email: e });
await no('not the team’s history', hist(tunde), /your own/);
await no('not someone else’s', hist(ife, tunde), /your own/);
ok('your own is fine', Array.isArray((await hist(tunde, tunde)).log));
await no('only the admin gives access', as(ife, 'ws_history_allow', { p_email: ife, p_on: true }), /app admin/);
await as(chris, 'ws_history_allow', { p_email: ife, p_on: true });
ok('then they can', Array.isArray((await hist(ife)).log) && (await boot(ife)).history);
const iso = (await q('select extract(isodow from ws_today())::int d'))[0].d;
ok('weekends are not recorded', (await q('select count(*)::int c from ws_log'))[0].c === (iso < 6 ? 1 : 0));
// yesterday's forgotten day ends at 5:00
await q("update ws_people set status='in', since=(ws_today()-1+time '08:50') at time zone 'Africa/Lagos', day_start=(ws_today()-1+time '08:50') at time zone 'Africa/Lagos' where email=$1", [kemi]);
await db.query('select ws_tick()');
const k = (await q("select status, to_char(since at time zone 'Africa/Lagos','HH24:MI') t from ws_people where email=$1", [kemi]))[0];
ok('a forgotten day ends at 5:00', k.status === 'off' && k.t === '17:00', k);
await as(kemi, 'ws_go_on_leave', { p_to: (await q('select (ws_today()+3)::text d'))[0].d });
ok('on leave', (await boot(ada)).people.find((x) => x.e === kemi).leave);
await as(kemi, 'ws_status', { p_status: 'in' });
ok('back early', !(await boot(ada)).people.find((x) => x.e === kemi).leave && (await q('select * from ws_leave')).length === 0);

// ── can't reach (made to think it is a working hour)
const def = (await q("select pg_get_functiondef('ws_tick'::regproc) d"))[0].d;
await db.exec(def.replace("ws_workday(t::date) and t::time between time '09:00' and time '17:00'", 'true').replace(/t::time >= time '17:00'/, 'false'));
await as(samuel, 'ws_status', { p_status: 'in' });
await q("update ws_people set since=now()-interval '20 minutes', active_at=now() where email=$1", [samuel]);
const ds = await as(chris, 'ws_dm', { p_email: samuel });
const ask = await say(chris, ds, 'Driver is at the gate. Can you go down?');
await db.query('select ws_tick()');
ok('nobody is asked straight away', (await q('select * from ws_reach')).length === 0);
await q("update ws_messages set created_at=now()-interval '16 minutes' where id=$1", [ask.id]);
await q("update ws_members set last_read=now()-interval '1 hour' where group_id=$1 and email=$2", [ds, samuel]);
await db.query('select ws_tick()'); await db.query('select ws_tick()');
let rr = await q('select * from ws_reach');
ok('asked once after 15 minutes', rr.length === 1 && rr[0].email === samuel && rr[0].state === 'asked', rr);
await no('a reason needs a time', as(samuel, 'ws_answer', { p_id: rr[0].id, p_why: 'No power', p_back: 'soon' }), /when you will be back/);
await as(zainab, 'ws_answer', { p_id: rr[0].id, p_why: 'fake', p_back: 'Not today' });
ok('nobody answers for them', (await q('select state from ws_reach'))[0].state === 'asked');
await as(samuel, 'ws_answer', { p_id: rr[0].id, p_why: 'No power', p_back: '11:30' });
ok('the sender sees the reason', (await boot(chris)).reach[0]?.why === 'No power');
ok('so do line managers', (await boot(ife)).reach[0]?.why === 'No power');
const z = await boot(zainab);
ok('everyone else only sees the time', z.reach.length === 0 && z.people.find((x) => x.e === samuel).back === '11:30' && !JSON.stringify(z).includes('No power'));
ok('the reason is not sent to others live', !(await q("select * from realtime.messages where payload::text like '%No power%' and topic not in ($1,$2,$3)", [`ws:${chris}`, `ws:${samuel}`, `ws:${ife}`])).length);

// ── Holler
await as(chris, 'ws_holler_join', { p_group: rev });
ok('others see it', (await boot(zainab)).hollers[rev].length === 1 && !(await boot(ada)).hollers[rev]);
await no('outsiders cannot join', as(ada, 'ws_holler_join', { p_group: rev }), /not in this group/);
await as(chris, 'ws_holler_join', { p_group: gen });
ok('one Holler at a time', !(await boot(zainab)).hollers[rev]);
await no('only from inside', as(zainab, 'ws_holler_call', { p_group: gen, p_email: ada }), /Join the Holler/);
await as(chris, 'ws_holler_call', { p_group: gen, p_email: ada });
ok('holler call queues a ring, not emailed immediately', (await q('select ws_job_holler_mail() j'))[0].j.length === 0);
await q("update ws_holler_rings set created_at=now()-interval '2 minutes 5 seconds' where group_id=$1 and email=$2", [gen, ada]);
const hm = (await q('select ws_job_holler_mail() j'))[0].j;
ok('holler email fires after 2 minutes if not joined', hm.length === 1 && hm[0].to === ada && hm[0].group === 'General', hm);
ok('holler email is not sent twice', (await q('select ws_job_holler_mail() j'))[0].j.length === 0);
await as(chris, 'ws_holler_call', { p_group: gen, p_email: zainab });
await as(zainab, 'ws_holler_join', { p_group: gen });
await q("update ws_holler_rings set created_at=now()-interval '3 minutes' where group_id=$1 and email=$2", [gen, zainab]);
ok('joining cancels the 2-minute holler email', (await q('select ws_job_holler_mail() j'))[0].j.length === 0);
await q("update ws_holler set beat_at=now()-interval '2 minutes'"); await db.query('select ws_tick()');
ok('a dropped person leaves', (await q('select * from ws_holler')).length === 0);

// ── emails and alerts (server only)
await q("update ws_alerts set created_at=now()-interval '31 minutes'");
await q("update ws_people set status='off' where email=$1", [zainab]);
const mail = (await q('select ws_job_mail() j'))[0].j;
ok('emails go only to people who are out', mail.length > 0 && mail.every((x) => ![samuel, tunde].includes(x.to)), mail.map((x) => x.to));
ok('names, not addresses, in the text', !JSON.stringify(mail.flatMap((x) => x.list.map((y) => y.text))).includes('@['));
ok('nobody is emailed twice', (await q('select ws_job_mail() j'))[0].j.length === 0);
const alerts = async () => (await q('select ws_job_message($1) j', [a1.id]))[0].j.to.length;
await as(zainab, 'ws_push_save', { p: { endpoint: 'https://push.example/zai', keys: {} } });
await q("update ws_people set status='off', day_start=null, leave_from=null, leave_to=null where email=$1", [zainab]);
ok('not marked in yet: alerted straight away', await alerts() === 1);
await q("update ws_people set day_start=now()-interval '1 day' where email=$1", [zainab]);
ok('the same the morning after', await alerts() === 1);
await q('update ws_people set day_start=now() where email=$1', [zainab]);
ok('finished for today: left for the email', await alerts() === 0);
await q('update ws_people set day_start=null, leave_from=ws_today(), leave_to=ws_today()+2 where email=$1', [zainab]);
ok('on leave: left for the email', await alerts() === 0);
await as(zainab, 'ws_push_drop', { p_endpoint: 'https://push.example/zai' });

// ── Phase 1: Tasks, subtasks, accountability due log, comments, privacy & recurring rules
ok('admin has All Tasks access; regular staff does not', (await boot(chris)).all_tasks === true && (await boot(ada)).all_tasks === false && (await boot(zainab)).all_tasks === false);
const t1 = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Audit social media accounts', g: rev, priority: 'high', due: day, who: [zainab, samuel], inf: [chris], tags: ['hr'] } });
ok('task created in project', t1.title === 'Audit social media accounts' && t1.who.length === 2 && t1.tags.join() === 'hr', t1);
ok('tagged teammates see the task', (await as(zainab, 'ws_tasks_list', { p_group: rev })).some((x) => x.id === t1.id));
ok('untagged teammates do not see others tasks', !(await as(ada, 'ws_tasks_list')).some((x) => x.id === t1.id));
const tPers = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Chris private desk item', g: null, who: [chris] } });
ok('untagged staff cannot see Personal task tagged to someone else', !(await as(zainab, 'ws_tasks_list')).some((x) => x.id === tPers.id));
await no('untagged staff cannot open task detail', as(zainab, 'ws_task_detail', { p_id: tPers.id }), /not here/);
await no('cannot attach a task to a non-project team channel', as(chris, 'ws_task_save', { p_id: null, p: { title: 'Bad channel task', g: gen } }), /ongoing project/);
await q('update team_access set can_all_tasks=true where email=$1', [ada]);
ok('granting can_all_tasks gives All Tasks access', (await boot(ada)).all_tasks === true && (await as(ada, 'ws_tasks_list')).some((x) => x.id === t1.id));
await q('update team_access set can_all_tasks=false where email=$1', [ada]);
ok('revoking can_all_tasks hides others tasks again', (await boot(ada)).all_tasks === false && !(await as(ada, 'ws_tasks_list')).some((x) => x.id === t1.id));
await as(chris, 'ws_task_delete', { p_id: tPers.id });
const sub1 = await as(zainab, 'ws_task_save', { p_id: null, p: { title: 'Twitter audit', p: t1.id, g: rev, who: [zainab] } });
const sub2 = await as(zainab, 'ws_task_save', { p_id: null, p: { title: 'TikTok audit', p: t1.id, g: rev, who: [samuel], status: 'done' } });
const t1AfterSubs = (await as(chris, 'ws_task_detail', { p_id: t1.id })).task;
ok('subtasks roll up counts', t1AfterSubs.sub_total === 2 && t1AfterSubs.sub_done === 1, t1AfterSubs);
await no('no subtask loops', as(chris, 'ws_task_save', { p_id: t1.id, p: { p: sub1.id } }), /loop/);
const nextDay = (await q('select (ws_today()+2)::text d'))[0].d;
const t1Ext = await as(zainab, 'ws_task_save', { p_id: t1.id, p: { due: nextDay, due_time: '15:00', remind: '1h', ext_why: 'Client delay' } });
const det1 = await as(chris, 'ws_task_detail', { p_id: t1.id });
ok('extending due date logs accountability history & due reminder', t1Ext.ext === 1 && t1Ext.due_time === '15:00' && t1Ext.remind === '1h' && det1.due_log.length === 1 && det1.due_log[0].reason === 'Client delay' && det1.reminders.length >= 2, det1);
const pastIso = new Date(Date.now() - 60e3).toISOString();
const tc1 = await as(samuel, 'ws_task_comment', { p_task: t1.id, p_body: `Checked with @[${zainab}] @Tomorrow 9:00 am`, p_reminders: [{ remind_at: pastIso, label: 'Follow up now' }] });
const detAfterCom = await as(chris, 'ws_task_detail', { p_id: t1.id });
ok('task comment & @reminder saved', detAfterCom.comments.length === 1 && tc1.u === samuel && detAfterCom.reminders.some((r) => r.kind === 'comment' && r.label === 'Follow up now'), detAfterCom.reminders);
const remMark = (await q('select max(id) i from realtime.messages'))[0].i;
await db.query('select ws_tick()');
const remPings = await q("select topic from realtime.messages where id > $1 and event = 'reminder_ping'", [remMark]);
const remMails = (await db.query('select ws_job_reminder_mail() j')).rows[0].j;
ok('ws_tick fires comment @reminder to Workspace and queues email', remPings.some((r) => r.topic === `ws:${samuel}`) && remPings.some((r) => r.topic === `ws:${zainab}`) && remMails.length >= 2, { remPings, remMails });
const t1Done = await as(zainab, 'ws_task_save', { p_id: t1.id, p: { status: 'done' } });
ok('completing tracks on_time and clears unsent due reminders', t1Done.on_time === true && t1Done.days_to_done === 0 && !!t1Done.done_at && (await as(chris, 'ws_task_detail', { p_id: t1.id })).reminders.filter((r) => r.kind === 'due').length === 0, t1Done);
await no('only author deletes task comment', as(chris, 'ws_task_comment_delete', { p_id: tc1.id }), /your own/);
await as(samuel, 'ws_task_comment_delete', { p_id: tc1.id });
ok('task comment deleted', (await as(chris, 'ws_task_detail', { p_id: t1.id })).comments.length === 0);
await no('only All Tasks users view recurring rules', as(zainab, 'ws_task_rules_list'), /All Tasks/);
await no('only All Tasks users create recurring rules', as(zainab, 'ws_task_rule_save', { p_id: null, p: { title: 'Daily standup', cadence: 'daily', hour: 9 } }), /All Tasks/);
const lagosHour = (await q("select extract(hour from (now() at time zone 'Africa/Lagos'))::int h"))[0].h;
const rId = await as(chris, 'ws_task_rule_save', { p_id: null, p: { title: 'Morning Check In', cadence: 'daily', hour: lagosHour, who: [zainab], due_offset: 0 } });
ok('recurring rule saved', (await as(chris, 'ws_task_rules_list')).some((r) => r.id === rId));
await db.query('select ws_tick()');
await db.query('select ws_tick()');
ok('ws_tick spawns recurring task once per day', (await as(zainab, 'ws_tasks_list')).filter((x) => x.title === 'Morning Check In').length === 1);
await as(chris, 'ws_task_rule_delete', { p_id: rId });
await as(chris, 'ws_task_delete', { p_id: t1.id });
ok('deleting parent archives subtasks too', !(await as(chris, 'ws_tasks_list')).some((x) => [t1.id, sub1.id, sub2.id].includes(x.id)));

// ── Phase 2: Project metadata, templates & Deliverables In Progress tracker
const pTpl = await as(chris, 'ws_group_save', {
  p_id: null,
  p: { kind: 'project', name: 'inDrive Q2 Launch', client: 'inDrive', services: ['Influencer marketing'], about: 'Creator wave', who: [zainab, samuel], role: 'Producer', stage: 'planning', lead: zainab, mgr: chris, start: day, end: nextDay, tpl: 'chorus' },
});
const bTpl = await boot(zainab);
const pObj = bTpl.groups.find((g) => g.id === pTpl);
ok('project template stores metadata & seeds starter tasks and deliverables', pObj && pObj.stage === 'planning' && pObj.lead === zainab && pObj.mgr === chris && pObj.tpl === 'chorus' && pObj.open_tasks === 5 && pObj.deliv_open === 3, pObj);
const metaUpd = await as(zainab, 'ws_project_meta', { p_id: pTpl, p: { stage: 'in_progress' } });
ok('project lead can update project stage inline', metaUpd.stage === 'in_progress', metaUpd);
await no('non-lead staff cannot update project meta', as(samuel, 'ws_project_meta', { p_id: pTpl, p: { stage: 'completed' } }), /Only line managers/);
const dl1 = await as(zainab, 'ws_deliverable_save', { p_id: null, p: { g: pTpl, subject: 'KieKie launch reel', deliv: '1x IG Reel + 2x Stories', who: [zainab], status: 'in_production', approval: 'internal_review', next: 'Send cut 1 to client', due: nextDay } });
ok('deliverable saved & listed in project', dl1.subject === 'KieKie launch reel' && (await as(samuel, 'ws_deliverables_list', { p_group: pTpl })).some((x) => x.id === dl1.id), dl1);
ok('outsiders cannot see project deliverables', !(await as(ada, 'ws_deliverables_list')).some((x) => x.id === dl1.id));
const dl1Live = await as(zainab, 'ws_deliverable_save', { p_id: dl1.id, p: { status: 'posted', approval: 'approved', live: true, url: 'https://instagram.com/reel/abc' } });
ok('deliverable marked live updates counts', dl1Live.live === true && dl1Live.approval === 'approved' && (await boot(zainab)).groups.find((g) => g.id === pTpl).deliv_live === 1, dl1Live);
await as(chris, 'ws_deliverable_delete', { p_id: dl1.id });
ok('deliverable archived', !(await as(chris, 'ws_deliverables_list', { p_group: pTpl })).some((x) => x.id === dl1.id));

// ── Phase 3: Page-in-a-Page hierarchy, Yjs snapshot save, comments, Meeting -> Task sync & HQ announcements
const bAdaZero = await boot(ada);
ok('regular teammate starts with ALL extra spaces locked by default (only HQ, General & Office open)', Array.isArray(bAdaZero.spaces) && bAdaZero.spaces.length === 0, bAdaZero.spaces);
await no('locked teammate cannot create playbook page until admin grants access', as(zainab, 'ws_page_save', { p_id: null, p: { scope: 'playbook', title: 'Blocked' } }), /do not have access/);
await as(chris, 'ws_space_access_bulk', { p_email: zainab, p_spaces: ['projects', 'playbook', 'meetings', 'shared'] });
const ppSaved = await as(zainab, 'ws_project_page_save', { p_id: pTpl, p: { checks: [{ id: 'c1', text: 'Brief locked', done: true }], info: 'Q2 Lagos creator push', agendas: 'Weekly Thu 10am' } });
ok('standalone project page studio checklist & brief save cleanly', ppSaved.checks?.[0]?.done === true && ppSaved.info === 'Q2 Lagos creator push' && ppSaved.agendas === 'Weekly Thu 10am', ppSaved);
const pgRoot = await as(chris, 'ws_page_save', { p_id: null, p: { scope: 'playbook', title: 'Vernacular SOPs', html: '<h2>Operating Manual</h2><p>Standard process</p>', ydoc: 'AQID' } });
const pgChild = await as(chris, 'ws_page_save', { p_id: null, p: { scope: 'playbook', p: pgRoot.id, title: 'Creator Onboarding', html: '<p>Step 1</p>' } });
const pgGrand = await as(zainab, 'ws_page_save', { p_id: null, p: { scope: 'playbook', p: pgChild.id, title: 'Contract Checklist', html: '<p>Sign NDA</p>' } });
const pgDet = await as(zainab, 'ws_page_get', { p_id: pgGrand.id });
ok('infinite page-in-a-page breadcrumbs & Yjs state saved', pgDet.crumbs.map((c) => c.title).join(' / ') === 'Vernacular SOPs / Creator Onboarding / Contract Checklist' && (await as(zainab, 'ws_page_get', { p_id: pgRoot.id })).page.ydoc === 'AQID', pgDet.crumbs);
await no('no page nesting loops', as(chris, 'ws_page_save', { p_id: pgRoot.id, p: { p: pgGrand.id } }), /loop/);
const pgPriv = await as(zainab, 'ws_page_save', { p_id: null, p: { scope: 'private', title: 'Zainab Scratchpad', html: '<p>Private notes</p>' } });
ok('private page only visible to owner', (await as(zainab, 'ws_pages_list', { p_scope: 'private' })).some((x) => x.id === pgPriv.id) && !(await as(chris, 'ws_pages_list', { p_scope: 'private' })).some((x) => x.id === pgPriv.id));
await no('others cannot open private page', as(chris, 'ws_page_get', { p_id: pgPriv.id }), /not here/);
const pgMtg = await as(chris, 'ws_page_save', { p_id: null, p: { scope: 'meeting', g: pTpl, title: 'inDrive Weekly Sync', att: [chris, zainab], mdate: day, html: '<p>Reviewed Q2 deliverables</p>' } });
const tFromMtg = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Send revised creator list', g: pTpl, mtg: pgMtg.id, who: [zainab] } });
ok('meeting note links synced action tasks two-way', tFromMtg.mtg === pgMtg.id && (await as(zainab, 'ws_page_get', { p_id: pgMtg.id })).tasks.some((t) => t.id === tFromMtg.id));
const pc1 = await as(zainab, 'ws_page_comment', { p_page: pgMtg.id, p_body: `Notes updated @[${chris}]` });
ok('page comment saved & listed', pc1.u === zainab && (await as(chris, 'ws_page_get', { p_id: pgMtg.id })).comments.length === 1);
await as(zainab, 'ws_page_comment_delete', { p_id: pc1.id });
ok('page comment deleted', (await as(chris, 'ws_page_get', { p_id: pgMtg.id })).comments.length === 0);
const ann = await as(chris, 'ws_hq_announce', { p_id: null, p: { kind: 'urgent', title: 'Client pitch at 2pm WAT', body: 'All leads in General 10 mins before.' } });
ok('HQ announcements saved & readable by everyone', (await as(ada, 'ws_hq_get')).announcements.some((a) => a.id === ann.id && a.kind === 'urgent'));
await no('non-managers cannot post HQ announcements', as(ada, 'ws_hq_announce', { p_id: null, p: { kind: 'announcement', title: 'Test' } }), /Only managers/);
await as(chris, 'ws_hq_announce_delete', { p_id: ann.id });
await as(chris, 'ws_page_delete', { p_id: pgRoot.id });
ok('deleting parent page archives nested subpages too', !(await as(chris, 'ws_pages_list')).some((x) => [pgRoot.id, pgChild.id, pgGrand.id].includes(x.id)));

// ── Vernacular HQ Profile, Space Access Control & Request Access workflow
const hqInit = await as(ada, 'ws_hq_get');
ok('HQ returns default Vernacular company intro', hqInit.profile?.welcome_title?.includes('Vernacular') && hqInit.profile?.contact_email === 'contact@vernacularltd.com', hqInit.profile);
await no('non-admin cannot edit HQ intro', as(ada, 'ws_hq_profile_save', { p: { welcome_title: 'Hacked' } }), /Only admins/);
const hqUpd = await as(chris, 'ws_hq_profile_save', { p: { tagline: 'Culture first.', contact_phone: '+234 800 000 0000' } });
ok('admin can update HQ intro & contact details', hqUpd.tagline === 'Culture first.' && hqUpd.contact_phone === '+234 800 000 0000', hqUpd);
const bAdaSpaces = await boot(ada);
ok('regular teammate still has zero extra spaces until granted', bAdaSpaces.spaces.length === 0, bAdaSpaces.spaces);
const hrPg = await as(chris, 'ws_page_save', { p_id: null, p: { scope: 'hr_legal', title: 'Employee Handbook 2026', html: '<p>Confidential</p>' } });
ok('hr_legal page hidden from teammates without hr_legal access', !(await as(ada, 'ws_pages_list', { p_scope: 'hr_legal' })).some((x) => x.id === hrPg.id));
await no('teammate without hr_legal cannot open or write hr_legal page', as(ada, 'ws_page_get', { p_id: hrPg.id }), /not here/);
await no('teammate without hr_legal cannot create hr_legal page', as(ada, 'ws_page_save', { p_id: null, p: { scope: 'hr_legal', title: 'Test' } }), /do not have access/);
const req1 = await as(ada, 'ws_access_request', { p_type: 'space', p_key: 'hr_legal', p_note: 'Need onboarding contract template' });
ok('teammate can request access to restricted space and admins see it', req1.status === 'pending' && (await boot(chris)).access_requests.some((r) => r.id === req1.id && r.who === ada && r.key === 'hr_legal'), req1);
await no('non-admin cannot approve access request', as(ada, 'ws_access_resolve', { p_id: req1.id, p_approve: true }), /Only admins/);
const res1 = await as(chris, 'ws_access_resolve', { p_id: req1.id, p_approve: true });
ok('admin approval immediately grants space access & unlocks pages', res1.approved === true && (await boot(ada)).spaces.includes('hr_legal') && (await as(ada, 'ws_pages_list', { p_scope: 'hr_legal' })).some((x) => x.id === hrPg.id), res1);
await as(chris, 'ws_space_access_set', { p_email: ada, p_space: 'hr_legal', p_allow: false });
ok('admin can revoke space access live via ws_space_access_set', !(await boot(ada)).spaces.includes('hr_legal') && !(await as(ada, 'ws_pages_list', { p_scope: 'hr_legal' })).some((x) => x.id === hrPg.id));
await as(chris, 'ws_page_delete', { p_id: hrPg.id });

// ── Custom Databases (Inline & Full-Page) + Row-as-Page Engine
const dbHost = await as(chris, 'ws_page_save', { p_id: null, p: { scope: 'playbook', title: 'Q4 Campaign Hub', html: '<p>Hub</p>' } });
const cdb = await as(chris, 'ws_page_save', { p_id: null, p: { p: dbHost.id, scope: 'playbook', kind: 'database', title: 'Creator Roster' } });
ok('new database auto-seeds default 4-column schema & 2 views', cdb.kind === 'database' && Array.isArray(cdb.schema) && cdb.schema.length === 4 && Array.isArray(cdb.views) && cdb.views.length === 2, cdb);
await no('teammate without playbook access cannot read database via ws_db_get', as(ada, 'ws_db_get', { p_id: cdb.id }), /Database not found/);
await no('teammate without playbook access cannot add rows to database', as(ada, 'ws_db_row_save', { p_db: cdb.id, p_row: null, p: { title: 'Sneaky row' } }), /Database not found/);
const dbR1 = await as(chris, 'ws_db_row_save', { p_db: cdb.id, p_row: null, p: { title: 'Tunde Creator Reel', props: { status: 'in_progress', owner: [chris] } } });
const rowMeta = (await as(chris, 'ws_pages_list', { p_scope: 'playbook' })).find((x) => x.id === dbR1.id);
ok('ws_db_row_save creates real row page with is_row=true and props', dbR1.db === cdb.id && rowMeta?.is_row === true && dbR1.props.status === 'in_progress' && dbR1.props.owner[0] === chris, { dbR1, rowMeta });
const dbR1Upd = await as(chris, 'ws_db_row_save', { p_db: cdb.id, p_row: dbR1.id, p: { props: { date: '2026-12-30' } } });
ok('partial db_props update merges without erasing sibling columns', dbR1Upd.props.status === 'in_progress' && dbR1Upd.props.date === '2026-12-30' && dbR1Upd.props.owner[0] === chris, dbR1Upd);
const dbBox = await as(chris, 'ws_db_get', { p_id: cdb.id });
ok('ws_db_get returns database metadata and active rows', dbBox.db.id === cdb.id && dbBox.rows.length === 1 && dbBox.rows[0].id === dbR1.id, dbBox);
const rowPage = await as(chris, 'ws_page_get', { p_id: dbR1.id });
ok('opening a database row as a page returns parent_db schema and full breadcrumbs', rowPage.parent_db?.id === cdb.id && rowPage.parent_db.schema.length === 4 && rowPage.crumbs.length === 3, rowPage);
const cdb2 = await as(chris, 'ws_page_save', {
  p_id: cdb.id,
  p: {
    schema: [...cdb.schema, { id: 'fee', name: 'Fee', type: 'number', format: 'ngn' }],
    views: [...cdb.views, { id: 'v_gal', name: 'Gallery', layout: 'gallery', filters: [], sorts: [], hiddenCols: [] }],
  },
});
ok('updating database schema and adding views persists cleanly', cdb2.schema.length === 5 && cdb2.views.length === 3, cdb2);
await as(chris, 'ws_page_delete', { p_id: dbR1.id });
ok('deleting database row removes it from ws_db_get rows', (await as(chris, 'ws_db_get', { p_id: cdb.id })).rows.length === 0);
await as(chris, 'ws_page_delete', { p_id: cdb.id });
await as(chris, 'ws_page_delete', { p_id: dbHost.id });

// ── Expressive Automation Engine (Tasks + Custom Databases + Conditions + Multi-step Actions + Run Log)
await no('teammate without All Tasks cannot list task automations', as(ada, 'ws_automations_list', { p_scope: 'tasks', p_target: null }), /do not have access/);
const autoRev = await as(chris, 'ws_automation_save', {
  p_id: null,
  p: {
    scope: 'tasks',
    name: 'High-Priority Review Alert',
    trigger: { type: 'status_changed', to: 'in_review' },
    conditions: { match: 'all', rules: [{ field: 'priority', op: 'is', val: 'high' }] },
    actions: [
      { type: 'post_chat', channel: 'general', message: 'Review needed: {{title}} by {{actor}}' },
      { type: 'add_comment', message: 'Auto-routed to review ({{priority}})' },
    ],
  },
});
ok('task automation saves with trigger, conditions & multi-step actions', autoRev.id && autoRev.actions.length === 2, autoRev);
const tLow = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Low Pri Draft', priority: 'low', who: [chris] } });
await as(chris, 'ws_task_save', { p_id: tLow.id, p: { status: 'in_review' } });
const runsAfterSkip = await as(chris, 'ws_automation_runs_list', { p_scope: 'tasks', p_target: null });
ok('condition filter skips non-matching low-priority task', runsAfterSkip.length === 0, runsAfterSkip);
const tHigh = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Hero Launch Deck', priority: 'high', who: [chris] } });
await as(chris, 'ws_task_save', { p_id: tHigh.id, p: { status: 'in_review' } });
const genMsgsAfter = await as(chris, 'ws_messages_in', { p_group: gen });
const tHighDet = await as(chris, 'ws_task_detail', { p_id: tHigh.id });
const runsAfterHit = await as(chris, 'ws_automation_runs_list', { p_scope: 'tasks', p_target: null });
ok('matching task fires BOTH chat post with resolved {{tokens}} and audit comment + logs run',
  (genMsgsAfter.list || []).some((m) => m.x.includes('Review needed: Hero Launch Deck by Christopher'))
  && tHighDet.comments.some((c) => c.x.includes('Auto-routed to review (high)'))
  && runsAfterHit.length === 1 && runsAfterHit[0].status === 'ok',
  { runs: runsAfterHit, comments: tHighDet.comments });

// All subtasks completed -> auto-complete parent task
const autoSub = await as(chris, 'ws_automation_save', {
  p_id: null,
  p: {
    scope: 'tasks',
    name: 'Complete Parent On Subtasks Done',
    trigger: { type: 'all_subtasks_done' },
    conditions: { match: 'all', rules: [{ field: 'status', op: 'is_not', val: 'done' }] },
    actions: [{ type: 'update_field', field: 'status', mode: 'set', value: 'done' }],
  },
});
const tPar = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Parent Deliverable', status: 'in_progress', who: [chris] } });
const tSub1 = await as(chris, 'ws_task_save', { p_id: null, p: { p: tPar.id, title: 'Step 1', who: [chris] } });
const tSub2 = await as(chris, 'ws_task_save', { p_id: null, p: { p: tPar.id, title: 'Step 2', who: [chris] } });
await as(chris, 'ws_task_save', { p_id: tSub1.id, p: { status: 'done' } });
ok('parent stays in_progress while 1 subtask remains open', (await as(chris, 'ws_task_detail', { p_id: tPar.id })).task.status === 'in_progress');
await as(chris, 'ws_task_save', { p_id: tSub2.id, p: { status: 'done' } });
ok('parent automatically flips to done when all subtasks complete', (await as(chris, 'ws_task_detail', { p_id: tPar.id })).task.status === 'done');

// Custom Database -> Create Real Task Bridge + Dry-run Test
const autoDb = await as(chris, 'ws_page_save', { p_id: null, p: { scope: 'playbook', kind: 'database', title: 'Creator Approvals' } });
const autoBridge = await as(chris, 'ws_automation_save', {
  p_id: null,
  p: {
    scope: 'database',
    target_id: autoDb.id,
    name: 'Approved Row -> Task',
    trigger: { type: 'status_changed', to: 'in_progress' },
    conditions: { match: 'all', rules: [] },
    actions: [{ type: 'create_task', title: 'Produce: {{title}}', priority: 'high', who_mode: 'admins' }],
  },
});
const dryRes = await as(chris, 'ws_automation_test', { p_id: autoBridge.id, p_item_id: null, p_dry: true });
ok('dry-run test previews actions cleanly without mutating', dryRes.status === 'ok' && dryRes.summary.includes('Would create task'), dryRes);
const aRow = await as(chris, 'ws_db_row_save', { p_db: autoDb.id, p_row: null, p: { title: 'Lagos Street Reel', props: { status: 'not_started' } } });
await as(chris, 'ws_db_row_save', { p_db: autoDb.id, p_row: aRow.id, p: { props: { status: 'in_progress' } } });
const allTasksAfterBridge = await as(chris, 'ws_tasks_list', {});
ok('custom database row change bridges straight into a real task in All Tasks', allTasksAfterBridge.some((x) => x.title === 'Produce: Lagos Street Reel'));

// Cleanup automation test fixtures
await as(chris, 'ws_automation_delete', { p_id: autoRev.id });
await as(chris, 'ws_automation_delete', { p_id: autoSub.id });
await as(chris, 'ws_automation_delete', { p_id: autoBridge.id });
await as(chris, 'ws_page_delete', { p_id: autoDb.id });
await as(chris, 'ws_task_delete', { p_id: tLow.id });
await as(chris, 'ws_task_delete', { p_id: tHigh.id });
await as(chris, 'ws_task_delete', { p_id: tPar.id });

// ── switched off and on under Team access
const set = (e, on) => q('update team_access set can_workspace=$2 where email=$1', [e, on]);
const asPerson = (who, sql, topic) => db.transaction(async (t) => {
  await t.query("select set_config('request.jwt.claims', $1, true), set_config('realtime.topic', $2, true)", [JSON.stringify({ role: 'authenticated', email: who, app_metadata: { provider: 'google' } }), topic || '']);
  await t.exec('set local role authenticated'); return (await t.query(sql)).rows; });
await as(samuel, 'ws_status', { p_status: 'in' });
await as(samuel, 'ws_holler_join', { p_group: rev });
await as(samuel, 'ws_push_save', { p: { endpoint: 'https://push.example/sam', keys: {} } });
await say(chris, rev, `@[${samuel}] are you there?`);
await q("insert into storage.objects (bucket_id, name) values ('workspace', $1)", [`${rev}/x.png`]);
ok('a member sees the group files', (await asPerson(samuel, 'select * from storage.objects')).some((x) => x.name === `${rev}/x.png`));
ok('and hears their own channel', (await asPerson(samuel, 'select * from realtime.messages', `ws:${samuel}`)).length > 0);
const mark = (await q('select max(id) i from realtime.messages'))[0].i;
await set(samuel, false);
await no('switched off means out', boot(samuel), /do not have access/);
for (const [f, a] of [['ws_activity', {}], ['ws_dm', { p_email: chris }], ['ws_beat', {}], ['ws_holler_join', { p_group: rev }], ['ws_messages_in', { p_group: rev }], ['ws_photos', { p_who: [chris] }], ['ws_push_save', { p: { endpoint: 'https://push.example/z', keys: {} } }]]) await no(`${f} is refused`, as(samuel, f, a), /do not have access/);
ok('no group files', (await asPerson(samuel, 'select * from storage.objects')).length === 0);
ok('no live updates', (await asPerson(samuel, 'select * from realtime.messages', `ws:${samuel}`)).length === 0 && (await asPerson(samuel, 'select * from realtime.messages', `holler:${rev}`)).length === 0);
ok('their open screen is told', (await q('select 1 from realtime.messages where id>$1 and topic=$2 and event=$3', [mark, `ws:${samuel}`, 'boot'])).length === 1);
ok('no calls, alerts or emails left', (await q("select (select count(*)::int from ws_holler where email=$1)+(select count(*)::int from ws_push where email=$1)+(select count(*)::int from ws_alerts where email=$1 and emailed_at is null) n", [samuel]))[0].n === 0);
b = await boot(chris);
ok('shown as out and gone from groups', b.people.find((x) => x.e === samuel).active === false && b.people.find((x) => x.e === samuel).status === 'off' && !b.groups.find((g) => g.id === rev).who.some((w) => w.e === samuel));
const s9 = await say(chris, rev, 'Anyone there? @all');
ok('new messages do not reach them', (await q('select 1 from ws_alerts where message_id=$1 and email=$2', [s9.id, samuel])).length === 0);
await no('nobody can message them', as(chris, 'ws_dm', { p_email: samuel }), /not in the workspace/);
const g9 = b.groups.find((g) => g.id === rev);
await as(chris, 'ws_group_save', { p_id: rev, p: { name: g9.name, client: g9.client, services: g9.services, who: g9.who.map((w) => w.e) } });
await set(samuel, true);
ok('switched on again: back in their projects, same role', (await boot(samuel)).groups.find((g) => g.id === rev)?.who.find((w) => w.e === samuel)?.role === 'Photographer');
await q("insert into team_access (email) values ('new@vernacularltd.com')");
await no('a new person starts without it', boot('new@vernacularltd.com'), /do not have access/);
ok('and is not listed', !(await boot(chris)).people.some((x) => x.e === 'new@vernacularltd.com'));
await set('new@vernacularltd.com', true);
ok('until it is ticked', (await boot('new@vernacularltd.com')).groups.map((g) => g.auto).join() === 'all');
await set('new@vernacularltd.com', false);
ok('unused and unticked leaves nothing', (await q("select 1 from ws_people where email='new@vernacularltd.com'")).length === 0);
await set(chris, false);
await no('an admin needs the tick too', boot(chris), /do not have access/);
await set(chris, true);
await no('the access list is closed to the browser', asPerson(chris, 'select * from ws_team'), /permission denied/);

// ── leaving the team
await q('update team_access set is_line_manager=false where email=$1', [ife]);
ok('no longer a manager', !(await boot(ife)).groups.some((g) => g.id === lm));
await say(chris, gen, `Thank you @[${tolu}]`);
await q('delete from team_access where email=$1', [tolu]);
await no('someone who left is out', boot(tolu), /not on the team/);
ok('and their name stays', (await boot(chris)).people.find((x) => x.e === tolu).active === false);

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
