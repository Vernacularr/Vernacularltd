// News: every published story, newest first. Stories are written, reviewed and published in the
// team dashboard (/team, Articles and news). Before each build, scripts/fetch-insights.mjs reads
// the published ones from the database into live.json; publishing a story rebuilds the site.
import { newsSummary } from './render.js';

const files = import.meta.glob('./live.json', { import: 'default', eager: true });
const rows = files['./live.json'] || [];

export const NEWS = rows.map((r) => ({ ...newsSummary(r.doc, r.slug, r.published_at), doc: r.doc }));
