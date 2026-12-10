// Insights: every published article, newest first. Articles are written, reviewed and published
// in the team dashboard (/team, Insights). Before each build, scripts/fetch-insights.mjs reads the
// published ones from the database into live.json; publishing an article rebuilds the site.
// The build (scripts/prerender.mjs) also writes a plain HTML page for each one, so search
// engines and link previews see the right title, description and text without running scripts.
import { renderArticle, summaryOf } from './render.js';

const files = import.meta.glob('./live.json', { import: 'default', eager: true });
const rows = files['./live.json'] || [];

export const AUDIENCES = [
  ['brands', 'For brands'],
  ['agencies', 'For agencies'],
  ['creators', 'For creators'],
];

export const ARTICLES = rows.map((r) => ({ ...summaryOf(r.doc, r.slug, r.published_at), html: renderArticle(r.doc, r.slug) }));

export const cover = (a) => a.cover;
export const audienceName = (key) => AUDIENCES.find(([k]) => k === key)?.[1] || '';
export const fmtDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtShort = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
