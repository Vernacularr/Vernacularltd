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
ok('weekends are not recorded', iso < 6 ? (await q('select count(*)::int c from ws_log'))[0].c >= 1 : (await q('select count(*)::int c from ws_log'))[0].c === 0);
// auto-in on boot/beat, auto-out after 1 hour away/inactive, manual break preserved
await q("update ws_people set status='off', active_at=now()-interval '2 hours' where email=$1", [kemi]);
await boot(kemi);
ok('opening workspace automatically marks an off teammate in', (await q('select status from ws_people where email=$1', [kemi]))[0].status === 'in');
await q("update ws_people set active_at=now()-interval '30 minutes' where email=$1", [kemi]);
await db.query('select ws_tick()');
ok('still in within 1 hour of activity', (await q('select status from ws_people where email=$1', [kemi]))[0].status === 'in');
await q("update ws_people set active_at=now()-interval '65 minutes' where email=$1", [kemi]);
await db.query('select ws_tick()');
ok('automatically marked out after 1 hour away', (await q('select status from ws_people where email=$1', [kemi]))[0].status === 'off');
await as(kemi, 'ws_beat');
ok('returning to the tab (ws_beat) automatically marks them in again', (await q('select status from ws_people where email=$1', [kemi]))[0].status === 'in');
await as(kemi, 'ws_status', { p_status: 'brk' });
await boot(kemi);
await as(kemi, 'ws_beat');
ok('manual break status is preserved across boot and beat', (await q('select status from ws_people where email=$1', [kemi]))[0].status === 'brk');
await q("update ws_people set day_start=null where email=$1", [kemi]);
await as(kemi, 'ws_go_on_leave', { p_to: (await q('select (ws_today()+3)::text d'))[0].d });
await boot(kemi);
ok('on leave stays off even when opening workspace', (await boot(ada)).people.find((x) => x.e === kemi).leave && (await q('select status from ws_people where email=$1', [kemi]))[0].status === 'off');
await as(kemi, 'ws_status', { p_status: 'in' });
ok('back early', !(await boot(ada)).people.find((x) => x.e === kemi).leave && (await q('select * from ws_leave')).length === 0);

// ── can't reach (made to think it is a working hour)
const def = (await q("select pg_get_functiondef('ws_tick'::regproc) d"))[0].d;
await db.exec(def.replace("ws_workday(t::date) and t::time between time '09:00' and time '17:00'", 'true'));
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
const hrPg = await as(chris, 'ws_page_save', { p_id: null, p: { scope: 'hr', title: 'Employee Handbook 2026', html: '<p>Confidential</p>' } });
const legalPg = await as(chris, 'ws_page_save', { p_id: null, p: { scope: 'legal', title: 'Master Services Agreement', html: '<p>Legal</p>' } });
ok('HR and Legal are completely separate spaces', hrPg.scope === 'hr' && legalPg.scope === 'legal' && (await boot(chris)).space_catalog.some((x) => x.id === 'hr') && (await boot(chris)).space_catalog.some((x) => x.id === 'legal') && !(await boot(chris)).space_catalog.some((x) => x.id === 'hr_legal'));
ok('hr page hidden from teammates without hr access', !(await as(ada, 'ws_pages_list', { p_scope: 'hr' })).some((x) => x.id === hrPg.id));
await no('teammate without hr cannot open or write hr page', as(ada, 'ws_page_get', { p_id: hrPg.id }), /not here/);
await no('teammate without hr cannot create hr page', as(ada, 'ws_page_save', { p_id: null, p: { scope: 'hr', title: 'Test' } }), /do not have access/);
const req1 = await as(ada, 'ws_access_request', { p_type: 'space', p_key: 'hr', p_note: 'Need onboarding contract template' });
ok('teammate can request access to restricted space and admins see it', req1.status === 'pending' && (await boot(chris)).access_requests.some((r) => r.id === req1.id && r.who === ada && r.key === 'hr'), req1);
await no('non-admin cannot approve access request', as(ada, 'ws_access_resolve', { p_id: req1.id, p_approve: true }), /Only admins/);
const res1 = await as(chris, 'ws_access_resolve', { p_id: req1.id, p_approve: true });
ok('admin approval immediately grants HR access without unlocking Legal', res1.approved === true && (await boot(ada)).spaces.includes('hr') && !(await boot(ada)).spaces.includes('legal') && (await as(ada, 'ws_pages_list', { p_scope: 'hr' })).some((x) => x.id === hrPg.id) && !(await as(ada, 'ws_pages_list', { p_scope: 'legal' })).some((x) => x.id === legalPg.id), res1);
await as(chris, 'ws_space_access_set', { p_email: ada, p_space: 'hr', p_allow: false });
ok('admin can revoke space access live via ws_space_access_set', !(await boot(ada)).spaces.includes('hr') && !(await as(ada, 'ws_pages_list', { p_scope: 'hr' })).some((x) => x.id === hrPg.id));
await as(chris, 'ws_page_delete', { p_id: hrPg.id });
await as(chris, 'ws_page_delete', { p_id: legalPg.id });
await no('non-admin cannot create studio spaces', as(ada, 'ws_space_create', { p_label: 'Secret Lab' }), /Only admins/);
const newSp = await as(chris, 'ws_space_create', { p_label: 'Finance Ops', p_desc: 'Budgets & vendor playbooks', p_accent: '#07A11C' });
ok('admin can create a new custom studio space', newSp.id === 'finance_ops' && (await boot(chris)).space_catalog.some((x) => x.id === 'finance_ops'));
const finPg = await as(chris, 'ws_page_save', { p_id: null, p: { scope: newSp.scope, title: 'Q1 Budget Guide' } });
ok('admin can create docs inside the newly created custom space', finPg.scope === 'finance_ops');
await no('non-admin without access cannot read docs in the new custom space', as(ada, 'ws_page_get', { p_id: finPg.id }), /not here/);
await as(chris, 'ws_space_access_set', { p_email: ada, p_space: newSp.id, p_allow: true });
ok('admin can grant access to the custom space and teammate sees its docs', (await as(ada, 'ws_pages_list', { p_scope: newSp.scope })).some((x) => x.id === finPg.id));
await no('core studio spaces cannot be deleted', as(chris, 'ws_space_delete', { p_id: 'projects' }), /Core workspace spaces/);
await no('non-admin cannot delete studio spaces', as(ada, 'ws_space_delete', { p_id: newSp.id }), /Only admins/);
await as(chris, 'ws_space_delete', { p_id: newSp.id });
ok('admin can delete a custom studio space cleanly', !(await boot(chris)).space_catalog.some((x) => x.id === newSp.id) && !(await boot(ada)).spaces.includes(newSp.id));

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

// ── Chat message reminders (Remind me alone & Remind us)
const rMsg = await say(chris, rev, 'Let us review the Revvo launch deck tomorrow morning');
const rAlone = await as(chris, 'ws_message_remind', {
  p_message: rMsg.id,
  p_remind_at: new Date(Date.now() + 3600e3).toISOString(),
  p_label: 'In 1 hour',
});
ok('message remind defaults to Just me (1 row for caller)', Array.isArray(rAlone) && rAlone.length === 1 && rAlone[0].to === chris);
ok('boot includes upcoming message reminders', (await boot(chris)).msg_reminders.some((r) => r.id === rAlone[0].id));
ok('other teammates do NOT see a Just-me reminder', !(await boot(samuel)).msg_reminders.some((r) => r.id === rAlone[0].id));
const rUs = await as(chris, 'ws_message_remind', {
  p_message: rMsg.id,
  p_remind_at: new Date(Date.now() - 60e3).toISOString(),
  p_recipients: [chris, samuel],
  p_label: 'Team follow-up',
  p_note: 'Check Revvo launch deck together',
});
ok('Remind us creates reminders for both selected teammates', Array.isArray(rUs) && rUs.length === 2 && rUs.some((r) => r.to === chris) && rUs.some((r) => r.to === samuel));
ok('teammate included in Remind us sees the scheduled reminder', (await as(samuel, 'ws_message_reminders_list', { p_group: rev })).some((r) => r.m === rMsg.id && r.to === samuel));
await no('someone outside the group cannot set a reminder on its message', as(ife, 'ws_message_remind', { p_message: rMsg.id, p_remind_at: new Date(Date.now() + 3600e3).toISOString() }), /not here any more/);
const msgRemMark = (await q('select max(id) i from realtime.messages'))[0].i;
await q('select public.ws_tick()');
const msgRemPings = await q("select topic, payload from realtime.messages where id > $1 and event = 'reminder_ping'", [msgRemMark]);
ok('ws_tick fires realtime reminder_ping for due chat message reminders to both recipients', msgRemPings.some((p) => p.topic === `ws:${chris}` && p.payload.kind === 'message' && p.payload.m === rMsg.id) && msgRemPings.some((p) => p.topic === `ws:${samuel}` && p.payload.kind === 'message' && p.payload.m === rMsg.id), msgRemPings);
const msgRemMailJobs = await q('select public.ws_job_reminder_mail() as out');
ok('ws_job_reminder_mail queues email/push delivery for fired chat message reminders', Array.isArray(msgRemMailJobs[0].out) && msgRemMailJobs[0].out.some((x) => x.kind === 'message' && x.m === rMsg.id && x.to === samuel));
await as(chris, 'ws_reminder_delete', { p_id: rAlone[0].id });
ok('cancelling a message reminder removes it cleanly', !(await as(chris, 'ws_message_reminders_list', { p_group: rev })).some((r) => r.id === rAlone[0].id));

// ── Multi-format Project Docs (Page, Database, Uploaded File, Attached Link)
const pFileDoc = await as(chris, 'ws_page_save', {
  p_id: null,
  p: {
    g: rev,
    scope: 'project',
    kind: 'file',
    title: 'Revvo Launch Brief.pdf',
    props: { file: { path: `${rev}/test-brief/Revvo-Launch-Brief.pdf`, name: 'Revvo Launch Brief.pdf', kind: 'pdf', size: 245000 } },
  },
});
ok('project supports uploaded file docs with kind=file', pFileDoc.kind === 'file' && pFileDoc.props?.file?.kind === 'pdf');
await no('project file doc rejects storage paths from another group', as(chris, 'ws_page_save', {
  p_id: null,
  p: { g: rev, scope: 'project', kind: 'file', title: 'Sneaky.pdf', props: { file: { path: `${gen}/x/Sneaky.pdf`, name: 'Sneaky.pdf', kind: 'pdf' } } },
}), /does not belong to this project/);
const pLinkDoc = await as(chris, 'ws_page_save', {
  p_id: null,
  p: {
    g: rev,
    scope: 'project',
    kind: 'link',
    title: 'Creator Shoot Sheet',
    props: { link: { url: 'https://docs.google.com/spreadsheets/d/abc123/edit', name: 'Creator Shoot Sheet', ext: 'Google Sheet', kind: 'sheet', embed: 'https://docs.google.com/spreadsheets/d/abc123/preview' } },
  },
});
ok('project supports attached link docs with kind=link', pLinkDoc.kind === 'link' && pLinkDoc.props?.link?.ext === 'Google Sheet');
await no('link doc requires a valid http(s) URL', as(chris, 'ws_page_save', {
  p_id: null,
  p: { g: rev, scope: 'project', kind: 'link', title: 'Bad link', props: { link: { url: 'javascript:alert(1)', name: 'Bad' } } },
}), /valid link/);
await as(chris, 'ws_page_delete', { p_id: pFileDoc.id });
await as(chris, 'ws_page_delete', { p_id: pLinkDoc.id });

// ── Office sync: every task or subtask tagged Responsible OR Informed syncs immediately
const offMark = (await q('select max(id) i from realtime.messages'))[0].i;
const infProjTask = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Review Revvo cutdown', g: rev, who: [chris], inf: [samuel] } });
ok('informed teammate immediately sees project task in their Office list', (await as(samuel, 'ws_tasks_list', {})).some((t) => t.id === infProjTask.id && t.inf.includes(samuel)));
const infPings = await q("select topic, event, payload from realtime.messages where id > $1 and topic = $2", [offMark, `ws:${samuel}`]);
ok('informed teammate receives realtime task sync and task_ping', infPings.some((m) => m.event === 'task' && m.payload.id === infProjTask.id) && infPings.some((m) => m.event === 'task_ping' && m.payload.kind === 'informed' && m.payload.id === infProjTask.id));
const otherParent = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Parent owned by Chris', g: rev, who: [chris] } });
const samSub = await as(chris, 'ws_task_save', { p_id: null, p: { title: 'Samuel subtask part', p: otherParent.id, g: rev, who: [samuel] } });
ok('subtask tagged to teammate immediately syncs into their Office list even when parent is owned by someone else', (await as(samuel, 'ws_tasks_list', {})).some((t) => t.id === samSub.id && t.p === otherParent.id));
await as(chris, 'ws_task_delete', { p_id: infProjTask.id });
await as(chris, 'ws_task_delete', { p_id: otherParent.id });

// ── Universal Notion-style inline comments (Docs highlight, Project checklists/about, Vernacular HQ)
const hlMark = (await q('select max(id) i from realtime.messages'))[0].i;
const chkCom = await as(chris, 'ws_inline_comment_add', {
  p_type: 'project',
  p_target: rev,
  p_body: `@[${samuel}] Why is this checklist item still pending?`,
  p_anchor: 'check:c1',
  p_kind: 'checklist',
  p_quote: 'Confirm client brief & creative direction',
});
ok('checklist inline comment saves with quote and anchor', chkCom.kind === 'checklist' && chkCom.anchor === 'check:c1' && chkCom.quote.includes('client brief'));
const hlPings = await q("select topic, event, payload from realtime.messages where id > $1 and topic = $2", [hlMark, `ws:${samuel}`]);
ok('mentioning a teammate in an inline comment fires realtime inline_ping', hlPings.some((m) => m.event === 'inline_ping' && m.payload.type === 'project' && m.payload.target === rev));
const chkRep = await as(samuel, 'ws_inline_comment_add', {
  p_type: 'project',
  p_target: rev,
  p_body: 'Client sends final approval at 2pm!',
  p_parent: chkCom.id,
});
ok('teammate can reply in the same inline comment thread', chkRep.p === chkCom.id && chkRep.anchor === 'check:c1');
const resolvedChk = await as(chris, 'ws_inline_comment_resolve', { p_id: chkCom.id, p_resolved: true });
ok('inline comment thread can be resolved cleanly', !!resolvedChk.resolved);
const hqCom = await as(samuel, 'ws_inline_comment_add', {
  p_type: 'hq',
  p_target: 'hq',
  p_body: `@[${chris}] Love this phrasing on Find it`,
  p_anchor: 'hq_manifesto',
  p_kind: 'text',
  p_quote: 'find the right words and visuals',
});
ok('HQ About/Manifesto supports highlight comments for everyone', (await as(chris, 'ws_inline_comments_list', { p_type: 'hq', p_target: 'hq' })).some((c) => c.id === hqCom.id));
await no('non-member cannot comment on a private project', as(ife, 'ws_inline_comment_add', { p_type: 'project', p_target: rev, p_body: 'Sneaking in' }), /do not have access/);
await as(chris, 'ws_inline_comment_delete', { p_id: chkCom.id });
await as(samuel, 'ws_inline_comment_delete', { p_id: hqCom.id });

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

// ── Goal Tracker: Vernacular 2027 Company Goals, Assigned Goals (locked targets) & Private Personal Goals
await no('only CEO/admin can create Vernacular 2027 company goals (teammate blocked)',
  as(tunde, 'ws_goal_save', { p: { kind: 'company', cycle: '2027', title: 'Unauthorized company goal' } }),
  /Only the CEO or workspace admins/);
await no('line manager cannot create top-level company goals',
  as(ife, 'ws_goal_save', { p: { kind: 'company', cycle: '2027', title: 'Manager company goal' } }),
  /Only the CEO or workspace admins/);
const coGoal = await as(chris, 'ws_goal_save', {
  p: {
    kind: 'company',
    cycle: '2027',
    title: 'Grow Vernacular Studio revenue to ₦250M',
    desc: 'Annual company-wide growth north star for 2027.',
    metric_type: 'currency',
    target: 250000000,
    unit: '₦',
    due: '2027-12-31',
  },
});
ok('CEO sets Vernacular 2027 company goal with default monthly cadence',
  coGoal.kind === 'company' && coGoal.cycle === '2027' && coGoal.cadence === 'monthly' && !!coGoal.next_checkin);
ok('every teammate can see Vernacular 2027 company goals',
  (await as(tunde, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === coGoal.id)
  && (await as(samuel, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === coGoal.id));
await no('teammate cannot edit Vernacular 2027 company goal',
  as(tunde, 'ws_goal_save', { p_id: coGoal.id, p: { current: 100000000 } }),
  /do not have permission/);

await no('regular teammate cannot assign a goal to another teammate',
  as(tunde, 'ws_goal_save', { p: { kind: 'assigned', owner: samuel, title: 'Unauthorized assign' } }),
  /Only the CEO, admins, or line managers/);
const goalPingMark = (await q('select max(id) i from realtime.messages'))[0].i;
const asgGoal = await as(ife, 'ws_goal_save', {
  p: {
    kind: 'assigned',
    cycle: '2027',
    owner: tunde,
    parent: coGoal.id,
    title: 'Close 10 retained Chorus brand accounts',
    desc: 'Build repeatable inbound & outbound Chorus retainers.',
    metric_type: 'number',
    target: 10,
    unit: 'accounts',
    due: '2027-09-30',
    cadence: 'biweekly',
    milestones: [{ title: 'Publish 2027 Chorus deck' }, { title: 'Close first 5 retainers' }],
  },
});
ok('line manager assigns goal linked to Vernacular 2027 with custom cadence & milestones',
  asgGoal.kind === 'assigned' && asgGoal.owner === tunde && asgGoal.assigned_by === ife
  && asgGoal.parent === coGoal.id && asgGoal.cadence === 'biweekly' && asgGoal.milestones.length === 2);
ok('assignee gets realtime goal_ping notification on assignment',
  (await q('select 1 from realtime.messages where id > $1 and topic = $2 and event = $3', [goalPingMark, `ws:${tunde}`, 'goal_ping'])).length >= 1);
ok('CEO/admin sees manager-assigned goal across the company',
  (await as(chris, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === asgGoal.id));
ok('assigner and assignee both see the assigned goal',
  (await as(ife, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === asgGoal.id)
  && (await as(tunde, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === asgGoal.id));
ok('peer cannot see another teammate assigned goal in list or company roll-up',
  !(await as(samuel, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === asgGoal.id)
  && !(await as(samuel, 'ws_goal_get', { p_id: coGoal.id })).aligned.some((g) => g.id === asgGoal.id));
ok('CEO sees aligned team goal under Vernacular 2027 company goal',
  (await as(chris, 'ws_goal_get', { p_id: coGoal.id })).aligned.some((g) => g.id === asgGoal.id));
await no('peer cannot open another teammate assigned goal directly',
  as(samuel, 'ws_goal_get', { p_id: asgGoal.id }), /Goal not found/);

// Teammate can update progress, tick milestones & post check-ins — CANNOT change locked target fields
await no('assignee cannot change locked goal title',
  as(tunde, 'ws_goal_save', { p_id: asgGoal.id, p: { title: 'Make it easier' } }), /Target details are locked/);
await no('assignee cannot change locked target number',
  as(tunde, 'ws_goal_save', { p_id: asgGoal.id, p: { target: 2 } }), /Target details are locked/);
await no('assignee cannot change locked due date',
  as(tunde, 'ws_goal_save', { p_id: asgGoal.id, p: { due: '2028-12-31' } }), /Target details are locked/);
await no('assignee cannot add or rename milestones on locked goal',
  as(tunde, 'ws_goal_save', { p_id: asgGoal.id, p: { milestones: [...asgGoal.milestones, { title: 'Extra' }] } }), /Only your upline or CEO/);
await no('assignee cannot delete assigned goal',
  as(tunde, 'ws_goal_delete', { p_id: asgGoal.id }), /Only the person who set this goal/);

const tickedMs = asgGoal.milestones.map((m, i) => (i === 0 ? { ...m, done: true } : m));
const progUpd = await as(tunde, 'ws_goal_save', { p_id: asgGoal.id, p: { current: 3, status: 'on_track', milestones: tickedMs } });
ok('assignee can update progress and tick existing milestones',
  Number(progUpd.current) === 3 && progUpd.milestones[0].done === true && progUpd.milestones[1].done === false);
const chkPingMark = (await q('select max(id) i from realtime.messages'))[0].i;
const chkRes = await as(tunde, 'ws_goal_checkin', {
  p_goal: asgGoal.id,
  p_status: 'on_track',
  p_value: 4,
  p_note: `Signed 4th retainer this week @[${ife}]`,
});
ok('assignee can post check-in updating progress & logging history',
  Number(chkRes.goal.current) === 4 && Number(chkRes.checkin.prev) === 3 && Number(chkRes.checkin.val) === 4);
ok('check-in pings assigner in realtime',
  (await q('select 1 from realtime.messages where id > $1 and topic = $2 and event = $3', [chkPingMark, `ws:${ife}`, 'goal_ping'])).length >= 1);

// Upline & CEO CAN edit locked target details
const uplineEdit = await as(ife, 'ws_goal_save', { p_id: asgGoal.id, p: { target: 12, due: '2027-10-31', cadence: 'monthly' } });
ok('assigner (upline) can update locked target number, due date & cadence',
  Number(uplineEdit.target) === 12 && uplineEdit.due === '2027-10-31' && uplineEdit.cadence === 'monthly');
const ceoEdit = await as(chris, 'ws_goal_save', { p_id: asgGoal.id, p: { title: 'Close 12 retained Chorus brand accounts' } });
ok('CEO/admin can also edit assigned goal target title', ceoEdit.title === 'Close 12 retained Chorus brand accounts');

// Personal goals are 100% strictly private — even CEO/Admin & uplines cannot see or touch them
const privGoal = await as(tunde, 'ws_goal_save', {
  p: {
    kind: 'personal',
    cycle: '2027',
    title: 'Save for personal creative residency',
    desc: 'Strictly private goal.',
    target: 100,
    due: '2027-12-01',
  },
});
ok('teammate creates strictly private personal goal with default monthly cadence',
  privGoal.kind === 'personal' && privGoal.owner === tunde && privGoal.cadence === 'monthly' && privGoal.can_edit_target === true);
ok('CEO/admin CANNOT see another teammate personal goal',
  !(await as(chris, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === privGoal.id));
ok('line manager CANNOT see another teammate personal goal',
  !(await as(ife, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === privGoal.id));
await no('CEO/admin CANNOT open teammate personal goal directly',
  as(chris, 'ws_goal_get', { p_id: privGoal.id }), /Goal not found/);
await no('CEO/admin CANNOT read inline comments on teammate personal goal',
  as(chris, 'ws_inline_comments_list', { p_type: 'goal', p_target: privGoal.id }), /do not have access/);
const privCom = await as(tunde, 'ws_inline_comment_add', {
  p_type: 'goal', p_target: privGoal.id, p_body: `Private note mentioning @[${chris}]`, p_anchor: 'goal_desc_1', p_kind: 'text', p_quote: 'Strictly private',
});
ok('owner can add inline comments on their personal goal', privCom.type === 'goal' && privCom.target === privGoal.id);
const privEdit = await as(tunde, 'ws_goal_save', { p_id: privGoal.id, p: { title: 'Creative residency 2027', current: 25 } });
ok('owner has full edit control on their personal goal', privEdit.title === 'Creative residency 2027' && Number(privEdit.current) === 25);
await as(tunde, 'ws_goal_delete', { p_id: privGoal.id });
ok('owner can delete their personal goal cleanly', !(await as(tunde, 'ws_goals_list', { p_cycle: '2027' })).some((g) => g.id === privGoal.id));

// ── Universal Highlight-to-Comment on Chat Messages & Tasks + Universal @Remind Anywhere
const hlMsg = await say(chris, gen, 'Confirm final Lagos shoot locations before Friday 4pm');
const hlMsgPingMark = (await q('select max(id) i from realtime.messages'))[0].i;
const msgHl = await as(tunde, 'ws_inline_comment_add', {
  p_type: 'message',
  p_target: hlMsg.id,
  p_body: `Checking Lekki studio availability @[${chris}]`,
  p_anchor: 'hl_msg_1',
  p_kind: 'text',
  p_quote: 'final Lagos shoot locations',
});
ok('teammate can highlight and comment on any chat message', msgHl.type === 'message' && msgHl.target === hlMsg.id && msgHl.quote === 'final Lagos shoot locations');
ok('group inline comments endpoint returns message highlight comments',
  (await as(chris, 'ws_inline_comments_group', { p_group: gen })).some((c) => c.id === msgHl.id));
ok('tagging someone inside a chat highlight comment pings them in realtime',
  (await q('select 1 from realtime.messages where id > $1 and topic = $2 and event = $3', [hlMsgPingMark, `ws:${chris}`, 'inline_ping'])).length >= 1);

const noteRem = await as(tunde, 'ws_remind_create', {
  p_remind_at: new Date(Date.now() - 5000).toISOString(),
  p_recipients: [tunde, chris],
  p_label: 'Follow up on shoot locations',
  p_note: 'Confirm Lekki studio booking',
  p_target_type: 'hq',
  p_target_id: 'hq',
});
ok('universal @Remind creates reminder for self and tagged teammates from anywhere',
  Array.isArray(noteRem) && noteRem.length === 2 && noteRem.every((r) => r.kind === 'note'));
const noteRemMark = (await q('select max(id) i from realtime.messages'))[0].i;
await db.exec('select public.ws_tick()');
ok('ws_tick fires universal note reminders via realtime ping',
  (await q('select 1 from realtime.messages where id > $1 and topic = $2 and event = $3', [noteRemMark, `ws:${tunde}`, 'reminder_ping'])).length >= 1
  && (await q('select 1 from realtime.messages where id > $1 and topic = $2 and event = $3', [noteRemMark, `ws:${chris}`, 'reminder_ping'])).length >= 1);
const noteRemMails = await db.query('select public.ws_job_reminder_mail() as out');
ok('universal note reminders also queue for email delivery',
  noteRemMails.rows[0].out.some((m) => m.kind === 'note' && m.note === 'Confirm Lekki studio booking'));

// ── 5-Minute Unseen @Mention Email Fallback (Workspace immediate ping -> Email after 5 min if unseen)
const mpMark = (await q('select max(id) i from realtime.messages'))[0].i;
const mp1 = await as(chris, 'ws_mention_ping', {
  p_to: tunde, p_type: 'hq', p_target: 'hq', p_title: 'Vernacular HQ', p_text: 'Check the Q1 announcement @Tunde Adeyemi',
});
ok('clicking someone in @ menu immediately notifies them in Workspace',
  !!mp1?.id && (await q('select 1 from realtime.messages where id > $1 and topic = $2 and event = $3', [mpMark, `ws:${tunde}`, 'mention_ping'])).length >= 1);
ok('brand-new @mention is NOT emailed immediately (waits 5 minutes)',
  !(await q('select 1 from ws_mention_mail_waiting where id = $1', [mp1.id])).length);
// Mark mp1 seen before 5 minutes -> must NEVER be emailed
await as(tunde, 'ws_mention_seen', { p_id: mp1.id });
await q("update ws_mention_alerts set created_at = now() - interval '6 minutes' where id = $1", [mp1.id]);
ok('seen @mention is NEVER emailed even after 5 minutes',
  !(await q('select 1 from ws_mention_mail_waiting where id = $1', [mp1.id])).length);
// Unseen @mention aged > 5 minutes -> queued for email
const mp2 = await as(chris, 'ws_mention_ping', {
  p_to: ife, p_type: 'hq', p_target: 'hq', p_title: 'Vernacular HQ', p_text: 'Please approve the studio deck @Ifeoma Nwosu',
});
await q("update ws_mention_alerts set created_at = now() - interval '6 minutes' where id = $1", [mp2.id]);
ok('unseen @mention after 5 minutes enters ws_mention_mail_waiting',
  (await q('select 1 from ws_mention_mail_waiting where id = $1', [mp2.id])).length === 1);
const mentionMails = (await q('select public.ws_job_mention_mail() as out'))[0].out;
ok('ws_job_mention_mail hands over unseen @mention for Resend email and marks emailed',
  mentionMails.some((m) => m.id === mp2.id && m.to === ife && m.title === 'Vernacular HQ')
  && (await q('select 1 from ws_mention_mail_waiting where id = $1', [mp2.id])).length === 0);

// ── Scheduled Hollers (ahead of time, meeting links & lobby join)
const shStart = new Date(Date.now() + 2 * 3600e3).toISOString();
const sh = await as(chris, 'ws_holler_schedule_save', {
  p: {
    title: 'Q1 Campaign Kickoff',
    notes: 'Review storyboard & creator shortlist.',
    starts_at: shStart,
    duration_mins: 45,
    invitees: [ife, tunde],
    open_to_team: true,
  },
});
ok('scheduled Holler creates shareable code and backing room hidden from chat sidebar',
  sh.code?.startsWith('vern-') && sh.title === 'Q1 Campaign Kickoff' && sh.duration_mins === 45
  && !(await boot(chris)).groups.some((g) => g.id === sh.g));
ok('scheduled Holler appears in ws_hollers_scheduled_list',
  (await as(tunde, 'ws_hollers_scheduled_list')).some((h) => h.id === sh.id));
ok('scheduled Holler queues a 10-minute-before reminder',
  (await q("select 1 from ws_reminders where kind = 'note' and target_type = 'holler' and target_id = $1 and recipient = $2", [sh.code, ife])).length === 1);
const shJoin = await as(samuel, 'ws_holler_schedule_join', { p_code: sh.code });
ok('open-to-team teammate can join scheduled Holler via code and gets room group',
  shJoin.holler.id === sh.id && shJoin.group.id === sh.g && shJoin.group.kind === 'holler');
await as(chris, 'ws_holler_schedule_cal_link', { p_id: sh.id, p_event_id: 'gcal_ev_123' });
ok('host can store Google Calendar event ID on scheduled Holler',
  (await as(chris, 'ws_hollers_scheduled_list')).find((h) => h.id === sh.id)?.calendar_event_id === 'gcal_ev_123');
await no('non-host cannot cancel another person scheduled Holler',
  as(samuel, 'ws_holler_schedule_cancel', { p_id: sh.id }), /Only the host or an admin/);
await as(chris, 'ws_holler_schedule_cancel', { p_id: sh.id });
ok('host can cancel scheduled Holler cleanly',
  !(await as(tunde, 'ws_hollers_scheduled_list')).some((h) => h.id === sh.id));

// ── Integrations & live .ics feed (never leaks tokens to browser)
const intRes = await as(chris, 'ws_integrations_list');
ok('integrations list auto-provisions personal ical_token without leaking OAuth tokens',
  intRes.ical_token?.length >= 20 && !JSON.stringify(intRes).includes('"tokens"'));
await q("select public.ws_job_oauth_save($1, 'google_calendar', 'chris@vernacularltd.com', array['calendar.events'], '{\"access_token\":\"secret_tok\"}'::jsonb)", [chris]);
ok('ws_integrations_list NEVER returns OAuth access tokens to the browser',
  !JSON.stringify(await as(chris, 'ws_integrations_list')).includes('secret_tok'));
await no('non-admin cannot configure workspace-wide webhooks',
  as(tunde, 'ws_integration_save', { p_provider: 'zapier', p_config: { url: 'https://hooks.zapier.com/x' }, p_workspace: true }), /Only admins/);
await as(chris, 'ws_integration_save', { p_provider: 'zapier', p_config: { url: 'https://hooks.zapier.com/x', events: ['task.created'] }, p_label: 'Zapier', p_workspace: true });
ok('admin saves workspace-wide Zapier webhook',
  (await as(tunde, 'ws_integrations_list')).workspace.some((w) => w.provider === 'zapier' && w.status === 'connected'));
const sh2 = await as(chris, 'ws_holler_schedule_save', {
  p: { title: 'Calendar Sync Check', starts_at: new Date(Date.now() + 3 * 3600e3).toISOString(), duration_mins: 30, invitees: [tunde], open_to_team: true },
});
const icsData = (await q('select public.ws_job_ics_feed($1) as f', [intRes.ical_token]))[0].f;
ok('ws_job_ics_feed returns upcoming Holler for personal calendar subscription',
  icsData?.email === chris && icsData.hollers.some((h) => h.id === sh2.id));

// ── 3-Tier Group Notifications: untagged group messages NEVER mail individually; 5+ aged >= 2h trigger digest
const digestGrp = await as(chris, 'ws_group_save', { p_id: null, p: { name: 'Digest Crew', client: 'Internal', services: ['Chorus'], who: [chris, tunde], role: 'Lead' } });
await q("update ws_members set last_read = now() - interval '4 hours', last_digest_at = null where group_id = $1 and email = $2", [digestGrp, tunde]);
await q("update ws_people set status = 'off' where email = $1", [tunde]);
const singleMsg = await say(chris, digestGrp, 'Quick casual update without any tag');
await q("update ws_alerts set created_at = now() - interval '35 minutes' where message_id = $1", [singleMsg.id]);
ok('single untagged group message does NOT enter ws_mail_waiting',
  !(await q('select 1 from ws_mail_waiting where message_id = $1 and email = $2', [singleMsg.id, tunde])).length);
// Add 4 more untagged messages (5 total) and backdate oldest > 2 hours
for (let k = 2; k <= 5; k++) {
  await say(chris, digestGrp, `Group chatter number ${k}`);
}
await q("update ws_messages set created_at = now() - interval '2 hours 15 minutes' where group_id = $1", [digestGrp]);
ok('5+ unread untagged group messages aged >= 2h trigger ws_group_digest_waiting',
  (await q('select msg_count from ws_group_digest_waiting where group_id = $1 and email = $2', [digestGrp, tunde]))[0]?.msg_count >= 5);
const digests = (await q('select public.ws_job_group_digest() as out'))[0].out;
ok('ws_job_group_digest returns group catch-up payload with previews and suppresses repeats',
  digests.some((d) => d.g === digestGrp && d.to === tunde && d.count >= 5 && d.preview.length === 3)
  && (await q('select public.ws_job_group_digest() as out'))[0].out.length === 0);

// ── Chat Power Suite: Quote-reply, Polls, Pin, Forward, Saved, Schedule Send, Bookmarks, Search, DM Read Receipt
const qrSrc = await say(chris, gen, 'Original brief message for quoting');
const qrRep = await as(tunde, 'ws_send', { p_id: crypto.randomUUID(), p_group: gen, p_body: 'On it right now!', p_reply_to: qrSrc.id });
ok('inline quote-reply attaches reply_to preview metadata', qrRep.reply_to?.id === qrSrc.id && qrRep.reply_to?.u === chris);

const pollMsg = await as(chris, 'ws_send', { p_id: crypto.randomUUID(), p_group: gen, p_body: '', p_poll: { question: 'Launch day?', multi: false, options: ['Monday', 'Tuesday', 'Friday'] } });
ok('poll created with 3 normalized options', pollMsg.poll?.question === 'Launch day?' && pollMsg.poll.options.length === 3);
let pv = await as(tunde, 'ws_poll_vote', { p_message: pollMsg.id, p_option: 'opt_1' });
pv = await as(tunde, 'ws_poll_vote', { p_message: pollMsg.id, p_option: 'opt_2' });
ok('single-choice poll moves vote cleanly to latest option',
  pv.poll.options[0].votes.length === 0 && pv.poll.options[1].votes.includes(tunde));
const pClosed = await as(chris, 'ws_poll_close', { p_message: pollMsg.id, p_closed: true });
ok('creator can close poll', pClosed.poll.closed === true);
await no('voting on closed poll is blocked', as(samuel, 'ws_poll_vote', { p_message: pollMsg.id, p_option: 'opt_1' }), /closed/i);

const pinned = await as(chris, 'ws_message_pin', { p_id: qrSrc.id, p_pin: true });
ok('message pin sets pinned metadata and shows in ws_group_pins',
  !!pinned.pinned && (await as(tunde, 'ws_group_pins', { p_group: gen })).some((x) => x.id === qrSrc.id));
await as(chris, 'ws_message_save', { p_message: qrSrc.id, p_save: true, p_note: 'Important brief' });
ok('saved message appears in ws_saved_messages_list and boot saved_ids',
  (await as(chris, 'ws_saved_messages_list')).some((x) => x.id === qrSrc.id)
  && (await boot(chris)).saved_ids.includes(qrSrc.id));

const fwdOut = await as(chris, 'ws_message_forward', { p_message: qrSrc.id, p_to_group: rev, p_note: 'Sharing here' });
ok('message forward carries forward_meta into target group', fwdOut.g === rev && fwdOut.fwd?.from === chris && fwdOut.x.includes('Sharing here'));

const bm = await as(chris, 'ws_bookmark_save', { p_group: gen, p_title: 'Studio Deck', p_url: 'https://vernacularltd.com/deck', p_kind: 'link' });
ok('channel bookmark saves and lists', (await as(tunde, 'ws_bookmarks_list', { p_group: gen })).some((x) => x.id === bm.id));
await as(chris, 'ws_bookmark_delete', { p_id: bm.id });
ok('channel bookmark deletes cleanly', !(await as(tunde, 'ws_bookmarks_list', { p_group: gen })).some((x) => x.id === bm.id));

const sm1 = await as(chris, 'ws_schedule_send', { p_group: gen, p_body: 'Scheduled morning hello', p_send_at: new Date(Date.now() + 3600e3).toISOString() });
ok('scheduled message created and listed', (await as(chris, 'ws_scheduled_messages_list', { p_group: gen })).some((x) => x.id === sm1.id));
await q("update ws_scheduled_messages set send_at = now() - interval '1 minute' where id = $1", [sm1.id]);
await q('select public.ws_tick()');
ok('ws_tick delivers due scheduled message into group',
  (await list(tunde, gen)).some((x) => x.x === 'Scheduled morning hello')
  && !(await as(chris, 'ws_scheduled_messages_list', { p_group: gen })).some((x) => x.id === sm1.id));

const sm2 = await as(chris, 'ws_schedule_send', { p_group: gen, p_body: 'Cancel me later', p_send_at: new Date(Date.now() + 7200e3).toISOString() });
await as(chris, 'ws_scheduled_message_cancel', { p_id: sm2.id });
ok('scheduled message can be cancelled', !(await as(chris, 'ws_scheduled_messages_list', { p_group: gen })).some((x) => x.id === sm2.id));

const srchPins = await as(tunde, 'ws_group_search', { p_group: gen, p_q: 'brief', p_filter: 'pinned' });
ok('ws_group_search filters pinned messages accurately', srchPins.some((x) => x.id === qrSrc.id));
const srchPolls = await as(tunde, 'ws_group_search', { p_group: gen, p_q: '', p_filter: 'polls' });
ok('ws_group_search filters polls accurately', srchPolls.some((x) => x.id === pollMsg.id));

// DM read receipt
const dmCT = await as(chris, 'ws_dm', { p_email: tunde });
await as(tunde, 'ws_read', { p_group: dmCT });
ok('DM group json exposes other_read timestamp', !!(await boot(chris)).groups.find((g) => g.id === dmCT)?.other_read);

// ── Holler Complete: DM-to-multi-person mid-call invite, ring payload hydration, ring_all, missed-holler chat cards & Meeting Notes
await as(chris, 'ws_holler_join', { p_group: dmCT });
const upg = await as(chris, 'ws_holler_invite_member', { p_group: dmCT, p_email: samuel });
ok('inviting a 3rd teammate into a DM Holler upgrades it to a multi-person room',
  upg.upgraded === true && upg.group.kind === 'holler' && upg.group.who.some((w) => w.e === samuel));
const ringEv = (await q("select payload from realtime.messages where topic=$1 and event='ring' order by id desc limit 1", [`ws:${samuel}`]))[0]?.payload;
ok('ring realtime payload hydrates upgraded holler group metadata for callee',
  ringEv?.g === upg.group.id && ringEv?.by === chris && ringEv?.group?.id === upg.group.id && ringEv?.group?.kind === 'holler');
// Leaving upgraded kind='holler' room before callee joins posts Missed Holler into caller<->callee DM
await as(chris, 'ws_holler_leave', { p_group: upg.group.id });
const dmCS = await as(chris, 'ws_dm', { p_email: samuel });
ok('missed holler from upgraded room posts into visible caller<->callee DM',
  (await list(samuel, dmCS)).some((x) => x.holler?.from === chris && x.holler?.to === samuel && x.holler?.status === 'missed'));
// Unanswered DM Holler posts missed card on caller leave and shows in Activity
const dmCA = await as(chris, 'ws_dm', { p_email: ada });
await as(chris, 'ws_holler_join', { p_group: dmCA });
await as(chris, 'ws_holler_leave', { p_group: dmCA });
ok('unanswered DM Holler posts Missed Holler message and appears in callee Activity',
  (await list(ada, dmCA)).some((x) => x.holler?.from === chris && x.holler?.to === ada && x.holler?.status === 'missed')
  && (await as(ada, 'ws_activity')).some((a) => a.g === dmCA && a.say?.holler?.to === ada));
// Answered DM Holler does NOT post Missed Holler card
const dmCZ = await as(chris, 'ws_dm', { p_email: zainab });
await as(chris, 'ws_holler_join', { p_group: dmCZ });
await as(zainab, 'ws_holler_join', { p_group: dmCZ });
await as(chris, 'ws_holler_leave', { p_group: dmCZ });
await as(zainab, 'ws_holler_leave', { p_group: dmCZ });
ok('answered DM Holler does not post a Missed Holler card',
  !(await list(zainab, dmCZ)).some((x) => !!x.holler));
// Group Holler ring_all + decline posts exactly one declined card
await as(chris, 'ws_holler_join', { p_group: rev });
await as(samuel, 'ws_holler_join', { p_group: rev });
const ringedN = await as(chris, 'ws_holler_ring_all', { p_group: rev });
ok('ws_holler_ring_all rings non-joined active members and skips joined callers',
  ringedN === 2 && (await q("select count(*)::int c from realtime.messages where event='ring' and payload->>'g'=$1 and topic in ($2,$3)", [rev, `ws:${zainab}`, `ws:${tolu}`]))[0].c >= 2);
await no('ws_holler_ring_all refuses callers not in the Holler', as(zainab, 'ws_holler_ring_all', { p_group: rev }), /Join the Holler/);
await as(zainab, 'ws_holler_decline', { p_group: rev, p_declined: true });
await as(chris, 'ws_holler_leave', { p_group: rev });
await as(samuel, 'ws_holler_leave', { p_group: rev });
await q('select public.ws_tick()');
const zCards = (await list(zainab, rev)).filter((x) => x.holler?.to === zainab && x.holler?.from === chris);
ok('declined group Holler posts exactly one declined card without duplicates on leave/tick',
  zCards.length === 1 && zCards[0].holler.status === 'declined');
const savedNotes = await as(chris, 'ws_holler_save_notes', {
  p_group: gen, p_title: 'Q1 Sprint Sync Notes', p_notes: 'Ship Chat & Holler upgrades',
  p_transcript: '[09:00] Christopher: Let us go live today', p_duration_secs: 420, p_attendees: [chris, tunde],
});
ok('ws_holler_save_notes creates a Meeting Notes doc in ws_pages and links it',
  savedNotes.page?.scope === 'meeting' && savedNotes.page?.title === 'Q1 Sprint Sync Notes'
  && (await list(tunde, gen)).some((x) => x.x.includes(savedNotes.url_pg)));

// ── leaving the team
await q('update team_access set is_line_manager=false where email=$1', [ife]);
ok('no longer a manager', !(await boot(ife)).groups.some((g) => g.id === lm));
await say(chris, gen, `Thank you @[${tolu}]`);
await q('delete from team_access where email=$1', [tolu]);
await no('someone who left is out', boot(tolu), /not on the team/);
ok('and their name stays', (await boot(chris)).people.find((x) => x.e === tolu).active === false);

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
