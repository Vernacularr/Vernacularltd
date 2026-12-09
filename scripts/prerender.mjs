// After `vite build`: write a real HTML file for /insights and every article, with its own
// title, description, canonical address, share-preview tags and readable text. Vercel serves
// these files directly, so search engines and WhatsApp/LinkedIn/X previews see the right page
// before any script runs. The app then starts as normal and replaces the fallback text.
import fs from 'node:fs';
import path from 'node:path';

const SITE = 'https://www.vernacularltd.com';
const dist = path.resolve('dist');
const shell = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const articles = JSON.parse(fs.readFileSync('src/insights/articles.json', 'utf8'));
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
  image: `${SITE}/img/insights/${articles[0].slug}.jpg`,
  imageAlt: articles[0].coverAlt,
  type: 'website',
  body: `<p>Insights</p><h1>Straight talk on attention that turns into belief.</h1><p>${esc(hubDesc)}</p><ul>${articles.map((a) =>
    `<li><a href="/insights/${a.slug}">${esc(a.headline)}</a> (${AUD[a.audience]}). ${esc(a.description)}</li>`).join('')}</ul>`,
  ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Insights', url: `${SITE}/insights`, description: hubDesc,
    hasPart: articles.map((a) => ({ '@type': 'Article', headline: a.headline, url: `${SITE}/insights/${a.slug}` })) },
}));

// each article
for (const a of articles) {
  const url = `${SITE}/insights/${a.slug}`;
  const image = `${SITE}/img/insights/${a.slug}.jpg`;
  const body = fs.readFileSync(`src/insights/${a.slug}.html`, 'utf8');
  write(`insights/${a.slug}`, page({
    url, title: a.title, description: a.description, image, imageAlt: a.coverAlt, type: 'article', body,
    ld: { '@context': 'https://schema.org', '@graph': [
      { '@type': 'Article', headline: a.headline, description: a.description, datePublished: a.date, dateModified: a.date, image,
        author: { '@type': 'Person', name: a.author.name, jobTitle: a.author.role }, publisher: { '@id': `${SITE}/#org` }, mainEntityOfPage: url },
      { '@type': 'Organization', '@id': `${SITE}/#org`, name: 'Vernacular', url: SITE, logo: `${SITE}/icon-512.png` },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Insights', item: `${SITE}/insights` },
        { '@type': 'ListItem', position: 2, name: a.headline, item: url }] },
    ] },
  }));
}
console.log(`prerendered /insights and ${articles.length} articles`);
