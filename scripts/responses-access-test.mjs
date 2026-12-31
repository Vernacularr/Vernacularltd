// Tries to get into the private responses page without permission: node scripts/responses-access-test.mjs
// In-memory copy. Never touches anything live.
import { add, db, handler } from './responses-local.mjs';

let bad = 0, n = 0;
const ok = (name, pass, got) => { n++; if (!pass) { bad++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got).slice(0, 300)); } };
const q = async (s, a) => (await db.query(s, a)).rows;
const HOST = 'www.vernacularltd.com';
const call = async (cookie, action, more = {}, headers = {}, method = 'POST') => {
  const res = { h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method, headers: { host: HOST, origin: `https://${HOST}`, cookie, ...headers }, body: { action, ...more } }, res);
  return res;
};
const signIn = async (email) => (await call('', 'enter', { email })).h['Set-Cookie']?.split(';')[0];
// the list, as someone signed in to /team
const team = (email, fn, ...a) => db.transaction(async (tx) => {
  await tx.exec('set local role authenticated');
  await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', email, app_metadata: { provider: 'google' } })]);
  return (await tx.query(`select public.${fn}(${a.map((_, i) => `$${i + 1}`).join(',')}) as v`, a)).rows[0].v;
}).then((v) => ({ v }), (e) => ({ error: e.message }));
const A = 'admin@example.com';
const F13 = '13th Month challenge';

// other things in the database that a viewer must never see
const brand = await add({ kind: 'brand', name: 'Secret Brand', email: 'b@brand.ng', fields: [{ label: 'Company or Brand Name', value: 'Secret Brand' }] });
const future = await add({ name: 'Future Person', page: '/next', fields: [{ label: 'Campaign', value: 'Next campaign' }] });
const spam = await add({ name: 'Spammer', status: 'spam', fields: [{ label: 'Campaign', value: F13 }] });
const tagged = await add({ name: 'Tagged', tags: ['retainer secret', 'maybe'], assigned_to: 'boss@example.com', fields: [{ label: 'Campaign', value: F13 }] });
await q("insert into enquiry_notes (enquiry_id, author, kind, body) values ($1, 'x', 'event', 'Assigned to boss@example.com')", [tagged]);

// ── signing in
const yes = await call('', 'enter', { email: ' Viewer@Example.com ' });
const viewer = yes.h['Set-Cookie']?.split(';')[0];
ok('someone on the list gets in with just their email', yes.code === 200 && /HttpOnly; Secure; SameSite=Strict/.test(yes.h['Set-Cookie']), yes);
ok('the sign-in is not kept in the database as it is', !JSON.stringify(await q('select * from response_sessions')).includes(viewer.split('=')[1]));
for (const e of ['stranger@example.com', 'staff@example.com', A]) {
  const r = await call('', 'enter', { email: e });
  ok(`${e} is refused`, r.code === 403 && !r.h['Set-Cookie'], r);
}
for (const a of ['verify', 'code', 'people', 'addPerson', 'removePerson']) ok(`the page can't ask for ${a}`, (await call(viewer, a, { email: 'x@x.co', campaign: F13 })).code === 400);

// ── without a sign-in
for (const a of ['me', 'list', 'decide', 'notes', 'addNote']) {
  ok(`${a}: refused without signing in`, (await call('', a, { id: tagged, email: 'a@b.co' })).code === 401);
  ok(`${a}: refused with a made-up sign-in`, (await call(`v_responses=${'a'.repeat(43)}`, a, { id: tagged, email: 'a@b.co' })).code === 401);
}
ok('refused from another website', (await call(viewer, 'list', {}, { origin: 'https://evil.example' })).code === 403);
ok('refused with no website', (await call(viewer, 'list', {}, { origin: undefined })).code === 403);
ok('refused as a plain link', (await call(viewer, 'list', {}, {}, 'GET')).code === 405);
ok('odd action names do nothing', (await call(viewer, 'constructor')).code === 400);

// ── what a viewer sees
const list = (await call(viewer, 'list')).body.data;
const seen = JSON.stringify(list);
ok('a viewer sees the responses for their form', list.length === 10, list.length);
ok('and no other enquiry, form or spam', !/Secret Brand|Future Person|Spammer/.test(seen));
ok('nor the owner or the team’s own tags', !/retainer secret|boss@example/.test(seen));
for (const [what, id] of [['another enquiry', brand], ['another form', future], ['spam', spam]]) {
  for (const a of ['decide', 'notes', 'addNote']) ok(`${a} on ${what} is refused`, (await call(viewer, a, { id, decision: 'maybe', body: 'x' })).code === 403);
}
ok('nothing was changed there', !(await q('select 1 from enquiry_notes where enquiry_id = any($1)', [[brand, future, spam]])).length);
ok('an odd id is refused', (await call(viewer, 'notes', { id: "' or 1=1" })).code === 400);

// ── deciding and notes
const d = await call(viewer, 'decide', { id: tagged, decision: 'shortlisted' });
ok('a decision is saved', d.code === 200 && d.body.data.tags.join() === 'shortlisted', d.body);
ok('and leaves the team’s tags alone', (await q('select tags from enquiries where id=$1', [tagged]))[0].tags.join() === 'retainer secret,shortlisted');
await call(viewer, 'decide', { id: tagged, decision: 'review' });
ok('it can be taken back', (await q('select tags from enquiries where id=$1', [tagged]))[0].tags.join() === 'retainer secret');
ok('a made-up decision is refused', (await call(viewer, 'decide', { id: tagged, decision: 'won' })).code === 403);
await call(viewer, 'addNote', { id: tagged, body: ' Lovely idea ', author: 'admin@example.com' });
const notes = (await call(viewer, 'notes', { id: tagged })).body.data;
ok('notes are signed by whoever wrote them', notes.at(-1).body === 'Lovely idea' && notes.at(-1).author === 'viewer@example.com', notes);
ok('decisions are on record, team activity is not shown', notes.filter((x) => x.kind === 'event').length === 2 && !JSON.stringify(notes).includes('Assigned'), notes);

// ── the list of people
for (const who of ['staff@example.com', 'viewer@example.com', 'stranger@example.com']) {
  for (const [fn, ...a] of [['response_people'], ['response_person_add', 'friend@example.com', F13], ['response_person_remove', 'viewer@example.com', F13]]) {
    ok(`${who} cannot use ${fn}`, /Only an admin/.test((await team(who, fn, ...a)).error));
  }
}
const people = (await team(A, 'response_people')).v;
ok('an admin sees the forms and who can view', people.campaigns.includes(F13) && people.campaigns.includes('Next campaign') && people.viewers[0].email === 'viewer@example.com', people);
ok('an admin can add someone', !(await team(A, 'response_person_add', ' Ada@Example.com ', 'Next campaign')).error);
ok('adding them twice is fine', !(await team(A, 'response_person_add', 'ada@example.com', 'Next campaign')).error);
ok('it records who added them', (await q("select added_by from response_viewers where email = 'ada@example.com'"))[0].added_by === A);
ok('a bad email is refused', !!(await team(A, 'response_person_add', 'nope', F13)).error);
const ada = await signIn('ada@example.com');
ok('they see only the form they were added to', (await call(ada, 'list')).body.data.map((r) => r.name).join() === 'Future Person');
await team(A, 'response_person_remove', 'ada@example.com', 'Next campaign');
ok('removing them signs them out at once', (await call(ada, 'list')).code === 401);
ok('and they cannot come back', !(await signIn('ada@example.com')));
await team(A, 'response_person_add', A, F13);
ok('an admin who adds themself gets in the same way', !!(await signIn(A)));
await q("update team_access set is_admin = false where email = $1", [A]);
ok('someone who stops being an admin loses the list', /Only an admin/.test((await team(A, 'response_people')).error));
await call(viewer, 'signOut');
ok('signing out ends the sign-in', (await call(viewer, 'list')).code === 401);
const old = await signIn('viewer@example.com');
await q("update response_sessions set expires_at = now()");
ok('an old sign-in stops working', (await call(old, 'list')).code === 401);

// ── straight to the database, as a visitor or a signed-in team member
for (const role of ['anon', 'authenticated']) {
  for (const s of ['select * from response_viewers', 'select * from response_sessions', "insert into response_viewers values ('x@x.co','x','x')",
    "select rv_one('x', gen_random_uuid())", "select rv_enter('viewer@example.com','x')", "select rv_list('x')", "select rv_listed('x')"]) {
    const refused = await db.transaction(async (tx) => { await tx.exec(`set local role ${role}`); await tx.query(s); }).then(() => false, (e) => /permission denied/.test(e.message));
    ok(`${role}: ${s.slice(0, 45)}`, refused);
  }
}
const open = await q("select p.proname from pg_proc p where p.proname like 'rv\\_%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))");
ok('a visitor cannot reach the list', (await q("select has_function_privilege('anon', 'public.response_people()', 'execute') as v"))[0].v === false);
ok('no function is left open', !open.length, open);

console.log(bad ? `${bad} of ${n} checks failed` : `All ${n} checks passed`);
process.exit(bad ? 1 : 0);
