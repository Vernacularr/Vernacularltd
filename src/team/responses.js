// The working behind the Responses page: turns saved enquiries from one campaign form into
// people, questions, counts and a spreadsheet. No screens here, so it can be tested on its own
// (scripts/responses-test.mjs).
import { csvSafe, fmtDate, who } from './shared.js';

// The team's decision on each person is kept as a tag on their enquiry, so it also shows in Enquiries.
export const DECISIONS = [
  ['shortlisted', 'Shortlisted'],
  ['maybe', 'Maybe'],
  ['not a fit', 'Not a fit'],
];
const DECISION_TAGS = DECISIONS.map(([k]) => k);
export const DECISION_NAME = { review: 'To review', ...Object.fromEntries(DECISIONS) };
export const decisionOf = (r) => DECISION_TAGS.find((t) => (r.tags || []).includes(t)) || 'review';
export const withDecision = (tags, d) => [...(tags || []).filter((t) => !DECISION_TAGS.includes(t)), ...(DECISION_TAGS.includes(d) ? [d] : [])];

const LABEL_MAX = 80; // api/enquiry.js keeps this much of a question's wording
export const labelKey = (s) => String(s || '').trim().slice(0, LABEL_MAX).trim();

export const campaignOf = (r) => r.fields?.find((f) => f.label === 'Campaign')?.value || '';
export const slugOf = (r) => /^\/([a-z0-9-]+)\/?$/.exec(r?.page || '')?.[1] || '';
export const answerTo = (r, label) => r.fields?.find((f) => labelKey(f.label) === label)?.value || '';

// every campaign that has answers, the most recently answered first
export function campaignsIn(rows) {
  const by = new Map();
  for (const r of rows || []) {
    const c = campaignOf(r);
    if (!c || r.status === 'spam') continue;
    const e = by.get(c) || { name: c, count: 0, last: '', slug: '' };
    e.count++;
    if (r.created_at > e.last) { e.last = r.created_at; e.slug = slugOf(r) || e.slug; }
    by.set(c, e);
  }
  return [...by.values()].sort((a, b) => (a.last < b.last ? 1 : -1));
}

// The form's questions in order, then any older wording that people answered before it was edited.
export function questionsFor(doc, rows) {
  const out = (doc?.questions || []).filter((q) => labelKey(q.label)).map((q) => ({ ...q, label: labelKey(q.label) }));
  const known = new Set(out.map((q) => q.label));
  for (const r of rows) {
    for (const f of r.fields || []) {
      const label = labelKey(f.label);
      if (!label || label === 'Campaign' || known.has(label)) continue;
      known.add(label);
      // without the form to say so, only these two are known to be choices
      const type = /platform/i.test(label) ? 'many' : /kind of content/i.test(label) ? 'one' : 'short';
      out.push({ id: `old-${out.length}`, type, label, options: [], old: !!doc });
    }
  }
  return out;
}

// "Instagram, X / Twitter, Other: Threads, Twitch" back into the boxes that were ticked.
// An option can hold a comma itself, so the form's own options are matched first.
export function picksOf(value, q) {
  const v = String(value || '').trim();
  if (!v) return [];
  if (q.type !== 'many') return [v];
  const options = (q.options || []).map((o) => String(o).trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  const out = [];
  let rest = v;
  while (rest) {
    if (/^Other: /.test(rest)) { out.push('Other'); break; } // always last, and typed by hand
    const hit = options.find((o) => rest === o || rest.startsWith(`${o}, `));
    const cut = hit ? hit.length : (rest.indexOf(', ') + 1 || rest.length + 1) - 1;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).replace(/^,\s*/, '');
  }
  return [...new Set(out.filter(Boolean))];
}
export const isChoice = (q) => ['many', 'one', 'dropdown'].includes(q.type);

// how many people gave each answer: the form's options (even those nobody picked), then anything else
export function tally(rows, q) {
  const n = new Map((q.options || []).map((o) => String(o).trim()).filter(Boolean).map((o) => [o, 0]));
  let answered = 0;
  for (const r of rows) {
    const picks = picksOf(answerTo(r, q.label), q);
    if (picks.length) answered++;
    for (const p of picks) n.set(p, (n.get(p) || 0) + 1);
  }
  return { answered, list: [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count) };
}

// People type followers by hand: "25,000 followers", "32k", "1.2M", "IG 20k, TikTok 45k".
// The biggest number in the answer is used; null when there isn't one.
export function followersOf(text) {
  const s = String(text || '').toLowerCase().replace(/(\d)[\s\u00a0](?=\d{3}(\D|$))/g, '$1,');
  let best = null;
  for (const m of s.matchAll(/(\d[\d.,]*)\s*(k\b|m\b|thousand|million|mil\b)?/g)) {
    let t = m[1].replace(/[.,]+$/, '');
    if (/^\d{1,3}([.,]\d{3})+$/.test(t) && !m[2]) t = t.replace(/[.,]/g, ''); // 25,000 or 25.000
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    else t = t.replace(',', '.');
    const x = parseFloat(t) * (/^(k|t)/.test(m[2] || '') ? 1e3 : m[2] ? 1e6 : 1);
    if (Number.isFinite(x) && x < 1e9 && (best === null || x > best)) best = Math.round(x);
  }
  return best;
}
export const FOLLOWER_BANDS = [
  ['Under 10,000', 0, 1e4], ['10,000 to 49,999', 1e4, 5e4], ['50,000 to 99,999', 5e4, 1e5],
  ['100,000 to 499,999', 1e5, 5e5], ['500,000 and up', 5e5, Infinity],
];
export const NOT_CLEAR = 'No clear number';
export function bandOf(r) {
  const n = followersOf(r.followers);
  return n === null ? NOT_CLEAR : FOLLOWER_BANDS.find(([, lo, hi]) => n >= lo && n < hi)[0];
}

// a link only when the person typed a web address; "@name" stays as words
export function profileUrl(v) {
  let s = String(v || '').trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (!/^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(s)) return null;
    s = `https://${s}`;
  }
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username ? u.href : null; } catch { return null; }
}
export const profileText = (v) => String(v || '').trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/$/, '');

// one entry per person: someone who sent the form twice counts once, with their newest answers
export function onePerPerson(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = r.email ? r.email.toLowerCase() : r.id;
    if (!by.has(k) || by.get(k).created_at < r.created_at) by.set(k, r);
  }
  return [...by.values()];
}

const lagosDay = (t) => new Date(new Date(t).getTime() + 3600e3).toISOString().slice(0, 10);
// responses for each day, quiet days included, up to the last `max` days
export function perDay(rows, max = 30, now = Date.now()) {
  const by = {};
  for (const r of rows) { const d = lagosDay(r.created_at); by[d] = (by[d] || 0) + 1; }
  const end = lagosDay(now);
  const first = Object.keys(by).sort()[0] || end;
  const out = [];
  for (let i = max - 1; i >= 0; i--) {
    const day = new Date(Date.parse(`${end}T00:00:00Z`) - i * 864e5).toISOString().slice(0, 10);
    if (day >= first || i < 7) out.push({ day, n: by[day] || 0 });
  }
  return out;
}

// one row per person, one column per question
export function toSheet(rows, questions, statusName = {}) {
  const cell = (v) => { const s = csvSafe(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['Received', ...questions.map((q) => q.label), 'Decision', 'Status', 'Owner', 'Other tags'];
  const lines = rows.map((r) => [
    fmtDate(r.created_at), ...questions.map((q) => answerTo(r, q.label)), DECISION_NAME[decisionOf(r)],
    statusName[r.status] || r.status, who(r.assigned_to), withDecision(r.tags, 'review').join(', '),
  ]);
  return '\uFEFF' + [head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
}
