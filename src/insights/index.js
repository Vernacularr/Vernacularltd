// Insights: every published article, newest first. To add one:
//   1. put its body in src/insights/<slug>.html and its cover in public/img/insights/<slug>.jpg
//   2. add its details to src/insights/articles.json
//   3. add it to public/sitemap.xml
// The build (scripts/prerender.mjs) also writes a plain HTML page for each one, so search
// engines and link previews see the right title, description and text without running scripts.
import list from './articles.json';

const bodies = import.meta.glob('./*.html', { query: '?raw', import: 'default', eager: true });

export const AUDIENCES = [
  ['brands', 'For brands'],
  ['agencies', 'For agencies'],
  ['creators', 'For creators'],
];

export const ARTICLES = list.map((a) => ({ ...a, html: bodies[`./${a.slug}.html`] || '' }));

export const cover = (a) => `/img/insights/${a.slug}.jpg`;
export const audienceName = (key) => AUDIENCES.find(([k]) => k === key)?.[1] || '';
export const fmtDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtShort = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
