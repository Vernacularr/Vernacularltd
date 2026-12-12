// After `vite build`: write a real HTML file for /insights and every article, with its own
// title, description, canonical address, share-preview tags and readable text. Vercel serves
// these files directly, so search engines and WhatsApp/LinkedIn/X previews see the right page
// before any script runs. The app then starts as normal and replaces the fallback text.
import fs from 'node:fs';
import path from 'node:path';
import { renderArticle, summaryOf } from '../src/insights/render.js';
import { renderNews, newsSummary, TYPES } from '../src/news/render.js';

const SITE = 'https://www.vernacularltd.com';
const dist = path.resolve('dist');
const shell = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const rows = JSON.parse(fs.readFileSync('src/insights/live.json', 'utf8'));
const articles = rows.map((r) => ({ ...summaryOf(r.doc, r.slug, r.published_at), doc: r.doc, published: r.published_at }));
const abs = (u) => (!u ? '' : /^https?:/.test(u) ? u : SITE + u);
// the share picture: the 1200 x 630 crop when the cover builder made one, otherwise the cover
const shareImage = (a) => abs(a.doc.cover?.og || a.cover);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const AUD = { brands: 'For brands', agencies: 'For agencies', creators: 'For creators' };

// plain, readable styling for the moment before the app takes over
const FALLBACK_CSS = '<style>.pre{max-width:720px;margin:0 auto;padding:120px 20px 80px;color:#F2EEE4;font:18px/1.7 Outfit,system-ui,sans-serif}.pre a{color:#F2EEE4}.pre h1{font-size:44px;line-height:1.05;margin:0 0 20px}.pre img{max-width:100%;height:auto;border-radius:12px}.pre nav,.pre .ni-share,.pre .ni-toc,.pre .ni-av,.pre .ni-ph{display:none}</style>';

function page({ url, title, description, image, imageAlt, type, body, ld }) {
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:site_name" content="Vernacular" />`,
    `<meta property="og:type" content="${type}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${esc(title.replace(/ · Vernacular$/, ''))}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    image && `<meta property="og:image" content="${image}" />`,
    image && `<meta property="og:image:alt" content="${esc(imageAlt || '')}" />`,
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}" />`,
    ld && `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
    FALLBACK_CSS,
  ].filter(Boolean).join('\n    ');
  let html = shell
    .replace(/<title>[^<]*<\/title>\s*/, '')
    .replace(/<meta name="description"[^>]*>\s*/, '')
    .replace('</head>', `    ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root"><div class="pre">${body}</div></div>`);
  if (!html.includes(`<link rel="canonical" href="${url}"`)) throw new Error(`prerender failed for ${url}`);
  return html;
}

function write(route, html) {
  const dir = path.join(dist, route);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

// the hub
const hubDesc = 'Points of view, playbooks and numbers for brands, agencies and creators.';
write('insights', page({
  url: `${SITE}/insights`,
  title: 'Insights · Vernacular',
  description: hubDesc,
  image: articles[0] ? shareImage(articles[0]) : '',
  imageAlt: articles[0]?.coverAlt,
  type: 'website',
  body: `<p>Insights</p><h1>Straight talk on attention that turns into belief.</h1><p>${esc(hubDesc)}</p><ul>${articles.map((a) =>
    `<li><a href="/insights/${a.slug}">${esc(a.headline)}</a> (${AUD[a.audience]}). ${esc(a.description)}</li>`).join('')}</ul>`,
  ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Insights', url: `${SITE}/insights`, description: hubDesc,
    hasPart: articles.map((a) => ({ '@type': 'Article', headline: a.headline, url: `${SITE}/insights/${a.slug}` })) },
}));

// each article
for (const a of articles) {
  const url = `${SITE}/insights/${a.slug}`;
  const image = shareImage(a);
  const body = renderArticle(a.doc, a.slug);
  write(`insights/${a.slug}`, page({
    url, title: a.title, description: a.description, image, imageAlt: a.coverAlt, type: 'article', body,
    ld: { '@context': 'https://schema.org', '@graph': [
      { '@type': 'Article', headline: a.headline, description: a.description, datePublished: a.date, dateModified: (a.doc.updated || a.date), image,
        author: { '@type': 'Person', name: a.author.name, jobTitle: a.author.role }, publisher: { '@id': `${SITE}/#org` }, mainEntityOfPage: url },
      { '@type': 'Organization', '@id': `${SITE}/#org`, name: 'Vernacular', url: SITE, logo: `${SITE}/icon-512.png` },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Insights', item: `${SITE}/insights` },
        { '@type': 'ListItem', position: 2, name: a.headline, item: url }] },
    ] },
  }));
}
// the links page in the social bios: its share preview; the links themselves load when it opens
write('links', page({
  url: `${SITE}/links`,
  title: 'Vernacular links',
  description: "Brand, marketing and studio production. We don't market at people. We market through communities.",
  image: `${SITE}/icon-512.png`,
  imageAlt: 'Vernacular',
  type: 'website',
  body: '<h1>Vernacular</h1><p><a href="/">Visit vernacularltd.com</a></p>',
}));

// News: the hub and every story
const NEWS = JSON.parse(fs.readFileSync('src/news/live.json', 'utf8')).map((r) => ({ ...newsSummary(r.doc, r.slug, r.published_at), doc: r.doc }));
const newsDesc = "Announcements from Vernacular: the launches we've led, the work we've signed and the results it delivered.";
const ORG = { '@type': 'Organization', '@id': `${SITE}/#org`, name: 'Vernacular', url: SITE, logo: `${SITE}/icon-512.png` };
write('news', page({
  url: `${SITE}/news`,
  title: 'News · Vernacular',
  description: newsDesc,
  image: NEWS[0] ? abs(NEWS[0].share) : '',
  imageAlt: NEWS[0]?.headline,
  type: 'website',
  body: `<p>News</p><h1>What we're launching, winning and building.</h1><p>${esc(newsDesc)}</p><ul>${NEWS.map((s) =>
    `<li><a href="/news/${s.slug}">${esc(s.headline)}</a> (${TYPES[s.type]}, ${s.date}). ${esc(s.summary)}</li>`).join('')}</ul>`,
  ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'News', url: `${SITE}/news`, description: newsDesc,
    hasPart: NEWS.map((s) => ({ '@type': 'NewsArticle', headline: s.headline, url: `${SITE}/news/${s.slug}` })) },
}));
NEWS.forEach((s, i) => {
  const url = `${SITE}/news/${s.slug}`;
  const image = abs(s.share);
  const html = page({
    url, title: s.seoTitle, description: s.description, image, imageAlt: s.cover.alt, type: 'article',
    body: renderNews(s.doc, s.slug, { prev: NEWS[i + 1] || null }),
    ld: { '@context': 'https://schema.org', '@graph': [
      { '@type': 'NewsArticle', headline: s.headline, description: s.description, datePublished: s.date, dateModified: s.updated || s.date,
        image: [image, abs(s.cover.src)], keywords: s.keywords, articleSection: TYPES[s.type],
        author: { '@id': `${SITE}/#org` }, publisher: { '@id': `${SITE}/#org` }, mainEntityOfPage: url },
      ORG,
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'News', item: `${SITE}/news` },
        { '@type': 'ListItem', position: 2, name: s.headline, item: url }] },
    ] },
  });
  write(`news/${s.slug}`, html.replace('</head>', `  ${s.keywords ? `<meta name="keywords" content="${esc(s.keywords)}" />\n    ` : ''}<meta property="article:published_time" content="${s.date}" />\n  </head>`));
});

// the sitemap: every page in public/sitemap.xml, with the Insights articles as they are now
const sitemapPath = path.join(dist, 'sitemap.xml');
const day = (d) => (d || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
const newest = articles.reduce((m, a) => (a.date > m ? a.date : m), '2026-12-09');
const insightsUrls = [`  <url><loc>${SITE}/insights</loc><lastmod>${newest}</lastmod></url>`,
  ...articles.map((a) => `  <url><loc>${SITE}/insights/${a.slug}</loc><lastmod>${day(a.doc.updated || a.date)}</lastmod></url>`)].join('\n');
const newsUrls = [`  <url><loc>${SITE}/news</loc><lastmod>${NEWS[0]?.date || newest}</lastmod></url>`,
  ...NEWS.map((s) => `  <url><loc>${SITE}/news/${s.slug}</loc><lastmod>${s.updated || s.date}</lastmod></url>`)].join('\n');
const sitemap = fs.readFileSync(sitemapPath, 'utf8')
  .split('\n').filter((l) => !l.includes(`${SITE}/insights`) && !l.includes(`${SITE}/news`)).join('\n')
  .replace('  <url><loc>' + SITE + '/contact', `${insightsUrls}\n${newsUrls}\n  <url><loc>${SITE}/contact`);
if (!sitemap.includes(`${SITE}/insights</loc>`)) throw new Error('sitemap: Insights not added');
if (!sitemap.includes(`${SITE}/news</loc>`)) throw new Error('sitemap: News not added');
fs.writeFileSync(sitemapPath, sitemap);

console.log(`prerendered /insights and ${articles.length} articles, /news and ${NEWS.length} stories`);
