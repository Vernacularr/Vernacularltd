// Checks the working behind the Responses page in /team (src/team/responses.js): node scripts/responses-test.mjs
import {
  bandOf, campaignsIn, decisionOf, followersOf, onePerPerson, perDay, picksOf, profileUrl, questionsFor, tally, toSheet, withDecision,
} from '../src/team/responses.js';
import { THIRTEENTH_MONTH as doc } from '../src/forms/seed.js';

let bad = 0, n = 0;
const is = (name, got, want) => {
  n++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  bad++; console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};

for (const [text, want] of [
  ['25,000 followers', 25000], ['25000', 25000], ['25.000', 25000], ['25 000', 25000], ['32k', 32000], ['32 K', 32000], ['1.2M', 1200000],
  ['1,5m', 1500000], ['IG 20k, TikTok 45.5k', 45500], ['10k - 15k', 15000], ['3 thousand', 3000], ['2 million', 2000000], ['1,284,000', 1284000],
  ['about 900', 900], ['', null], [null, null], ['a lot', null], ['12.5k+', 12500], ['0', 0], ['5000 on 2 pages', 5000],
]) is(`followers "${text}"`, followersOf(text), want);
is('band edge', [bandOf({ followers: '9,999' }), bandOf({ followers: '10k' }), bandOf({ followers: '2m' }), bandOf({ followers: 'lots' })],
  ['Under 10,000', '10,000 to 49,999', '500,000 and up', 'No clear number']);

const many = { type: 'many', options: ['Instagram', 'X / Twitter', 'Film, TV', 'Film'] };
is('ticked boxes', picksOf('Instagram, X / Twitter', many), ['Instagram', 'X / Twitter']);
is('an option with a comma', picksOf('Film, TV, Instagram', many), ['Film, TV', 'Instagram']);
is('other, typed with commas', picksOf('Instagram, Other: Threads, Twitch', many), ['Instagram', 'Other']);
is('an option since removed', picksOf('Snapchat, Instagram', many), ['Snapchat', 'Instagram']);
is('one choice keeps its comma', picksOf("Yes, I'm available", { type: 'one' }), ["Yes, I'm available"]);
is('no answer', picksOf('', many), []);

is('profile links', [profileUrl('instagram.com/ada'), profileUrl('https://tiktok.com/@ada'), profileUrl('@ada'), profileUrl('javascript:alert(1)'), profileUrl('ada@gmail.com'), profileUrl('https://a@evil.com'), profileUrl('ada on ig')],
  ['https://instagram.com/ada', 'https://tiktok.com/@ada', null, null, null, null, null]);

is('decision', [decisionOf({ tags: ['vip', 'maybe'] }), decisionOf({ tags: [] }), decisionOf({})], ['maybe', 'review', 'review']);
is('changing it keeps other tags', withDecision(['vip', 'maybe'], 'shortlisted'), ['vip', 'shortlisted']);
is('taking it back', withDecision(['vip', 'maybe'], 'review'), ['vip']);

const row = (o, fields = {}) => ({ id: '1', created_at: '2026-12-20T10:00:00Z', status: 'new', tags: [], page: '/13th-month', ...o,
  fields: [{ label: 'Campaign', value: '13th Month challenge' }, ...Object.entries(fields).map(([label, value]) => ({ label, value }))] });
const rows = [
  row({}, { 'Your Name': 'Ada', 'Which Platforms Do You Actively Create On?': 'TikTok, YouTube', 'Old question': 'Hi' }),
  row({ created_at: '2026-12-21T23:30:00Z' }, { 'Your Name': '=HYPERLINK("x")', 'Which Platforms Do You Actively Create On?': 'TikTok' }),
];
is('campaigns leave out spam and website forms', campaignsIn([...rows, row({ status: 'spam' }), { ...rows[0], fields: [] }]).map((c) => [c.name, c.count, c.slug]), [['13th Month challenge', 2, '13th-month']]);
const qs = questionsFor(doc, rows);
is('every question, then older ones', [qs.length, qs.at(-1).label, qs.at(-1).old], [doc.questions.length + 1, 'Old question', true]);
is('works when the form is gone', questionsFor(null, rows).map((q) => q.label), ['Your Name', 'Which Platforms Do You Actively Create On?', 'Old question']);
const t = tally(rows, qs.find((q) => q.key === 'platform'));
is('counts', [t.answered, t.list[0], t.list[1], t.list.length], [2, { name: 'TikTok', count: 2 }, { name: 'YouTube', count: 1 }, 5]);
const days = perDay(rows, 30, Date.parse('2026-12-24T09:00:00Z'));
is('days use Lagos time and keep quiet ones', days.map((d) => `${d.day.slice(8)}:${d.n}`).join(' '), '18:0 19:0 20:1 21:0 22:1 23:0 24:0');
is('a repeat sender counts once, newest answers', onePerPerson([{ id: 1, email: 'A@x.ng', created_at: '1' }, { id: 2, email: 'a@x.ng', created_at: '2' }, { id: 3 }]).map((r) => r.id), [2, 3]);
is('no responses still draws a week', perDay([]).length, 7);

const sheet = toSheet(rows, qs, { new: 'New' }).split('\r\n');
is('sheet has a line per person', sheet.length, 3);
is('a formula is made harmless', sheet[2].includes(`"'=HYPERLINK(""x"")"`), true);

console.log(bad ? `${bad} of ${n} checks failed` : `All ${n} checks passed`);
process.exit(bad ? 1 : 0);
