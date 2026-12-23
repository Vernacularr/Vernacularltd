// Turns a news story (its details and its list of blocks) into its page's HTML. Like articles, one
// renderer serves the live site, the private preview, the editor's preview and the build step.
// News is written in the same editor as articles (/team) and saved in the same table, with
// doc.type = 'news'.
import { esc, inline, plain, block as articleBlock, anchors, SITE } from '../insights/render.js';

export const TYPES = {
  launch: 'Launch',
  client: 'Client win',
  team: 'Team',
  press: 'Press and awards',
  merger: 'Merger',
};
// the filter labels on the News page
export const TYPE_PLURAL = { launch: 'Launches', client: 'Client wins', team: 'Team', press: 'Press and awards', merger: 'Mergers' };

export const PRESS = {
  boilerplate: 'Vernacular is a brand, marketing and studio agency in Lagos. We find the language communities already trust, make work around it and move it through the people and channels that matter to them.',
  email: 'contact@vernacularltd.com',
};

const at = (iso) => new Date(`${iso}T12:00:00Z`);
export const longDate = (iso) => at(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayOf = (iso) => String(Number(iso.slice(8, 10)));
export const monthYear = (iso) => at(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

const pic = (p, first = false, style = '') => `<img src="${esc(p.src)}"${style && ` style="${style}"`}${p.w ? ` width="${Number(p.w)}" height="${Number(p.h)}"` : ''} alt="${esc(p.alt)}" ${first ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
const initials = (name) => String(name || 'V').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

function block(b, ids) {
  if (b.type === 'photos') {
    const ps = (b.items || []).filter((p) => p.src);
    // two pictures are shown whole at one height, never cropped: they are often graphics with words on them.
    // When one is much wider than the other (mix), phones stack them
    const shape = ps.map((p) => Number(p.w) / Number(p.h));
    if (ps.length === 2 && shape.every((r) => r > 0 && Number.isFinite(r))) {
      const mix = Math.max(...shape) / Math.min(...shape) > 1.3;
      return `<div class="nw-gal n2 fit${mix ? ' mix' : ''}">${ps.map((p, i) => pic(p, false, `--r:${shape[i].toFixed(4)}`)).join('')}</div>`;
    }
    return ps.length ? `<div class="nw-gal n${ps.length}">${ps.map((p) => pic(p)).join('')}</div>` : '';
  }
  if (b.type === 'quote') {
    if (!b.text?.trim()) return '';
    const by = [b.by, b.role].filter((v) => v?.trim()).join(', ');
    return `<figure class="ni-pull"><span class="ni-av" aria-hidden="true">${esc(initials(b.by))}</span><div><blockquote>${inline(b.text)}</blockquote>${by ? `<figcaption>${esc(by)}</figcaption>` : ''}</div></figure>`;
  }
  if (b.type === 'button') {
    const href = /^(https?:\/\/|\/|mailto:)/i.test(String(b.link || '').trim()) ? b.link.trim() : '';
    return b.button?.trim() && href ? `<p><a class="btn btn-black" href="${esc(href)}">${esc(b.button)} <i aria-hidden="true">→</i></a></p>` : '';
  }
  return articleBlock(b, ids);
}

// the whole story: header, cover, body and the side panel
export function renderNews(doc, slug, { prev = null } = {}) {
  const url = `${SITE}/news/${slug || ''}`;
  const type = TYPES[doc.category] ? doc.category : 'launch';
  const share = encodeURIComponent(`${plain(doc.headline)} ${url}`);
  const c = doc.cover || {};
  const blocks = doc.blocks || [];
  const ids = anchors(blocks);
  const facts = (doc.facts || []).filter((f) => f.label?.trim() && f.text?.trim());
  const pair = c.layout === 'pair';
  const cover = pair
    ? (c.src || c.second?.src) && `<div class="nw-pair">${[c, c.second].filter((p) => p?.src).map((p, i) => pic(p, i === 0)).join('')}</div>`
    : c.src && `<div class="ni-art ni-cover nw-cover">${pic(c, true)}</div>`;
  return `
<section class="pg-hero dark" data-type="${type}" aria-labelledby="it-h">
  <div class="lfield " data-field="" style="--c:#FFC21C" aria-hidden="true"></div>
  <div class="inner">
    <nav class="ni-crumb" aria-label="Breadcrumb"><a href="/news">News</a><span aria-hidden="true">/</span><span>${TYPES[type]}</span></nav>
    <div class="ni-tagline"><span class="ni-tag mk" data-anchor="">${TYPES[type]}</span>${doc.date ? `<time class="ni-meta" datetime="${esc(doc.date)}">${longDate(doc.date)}</time>` : '<span class="ni-meta">Not published yet</span>'}</div>
    <h1 class="ni-h1 nw-h1 rv" id="it-h">${esc(plain(doc.headline))}</h1>
    <p class="ni-sum nw-sum rv">${inline(doc.summary)}</p>
    <div class="ni-share" style="margin-top:28px" aria-label="Share this story">
      <button class="btn btn-line ni-sm" type="button" data-copy="url" data-msg="Link copied">Copy link</button>
      <a class="btn btn-line ni-sm" href="https://wa.me/?text=${share}" target="_blank" rel="noopener">WhatsApp</a>
      <a class="btn btn-line ni-sm" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}" target="_blank" rel="noopener">LinkedIn</a>
    </div>
  </div>
</section>
${cover ? `<div class="dark" style="padding-top:clamp(28px,4vw,48px)"><div class="inner ni-coverwrap">${cover}</div></div>` : ''}
<div class="cream ni-readband">
  <div class="inner ni-read2">
    <div class="ni-body">
      ${blocks.map((b) => block(b, ids)).filter(Boolean).join('\n      ')}
      <div class="ni-pn">
        ${prev ? `<a href="/news/${esc(prev.slug)}"><span>← Previous</span><b>${esc(prev.headline)}</b></a>` : ''}
        <a href="/news"><span>All news →</span><b>See everything we’ve announced</b></a>
      </div>
    </div>
    <aside class="ni-facts" aria-label="At a glance and press">
      ${facts.length ? `<div class="ni-fbox"><h3>At a glance</h3>
        <dl>${facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.text)}</dd></div>`).join('')}</dl></div>` : ''}
      <div class="ni-fbox"><h3>Media contact</h3><p style="font-size:15.5px">For interviews, quotes and pictures:<br><a href="mailto:${PRESS.email}">${PRESS.email}</a></p>
        <button class="btn btn-black" type="button" data-copy="${PRESS.email}" data-msg="Email address copied">Copy email address</button></div>
    </aside>
  </div>
</div>`;
}

// the details the News lists and search pages show
export function newsSummary(doc, slug, publishedAt) {
  const headline = plain(doc.headline);
  const c = doc.cover || {};
  return {
    slug,
    type: TYPES[doc.category] ? doc.category : 'launch',
    date: doc.date || (publishedAt || '').slice(0, 10),
    updated: doc.updated || '',
    headline,
    summary: plain(doc.summary),
    seoTitle: doc.title?.trim() || headline,
    description: doc.description || '',
    keywords: doc.keywords || '',
    cover: { src: c.src || '', w: c.w, h: c.h, alt: c.alt || '' },
    share: c.og || c.src || '',
  };
}

// text left in square brackets, like "[Insert quote]" or "[Name, Title]". Links ([text](address))
// and ordinary asides like "[sic]" are fine.
const LEFTOVER = /\[(?=[A-Z]|insert|add|tbc|tbd|to be|name|title|link|quote|date)[^\]\n]*\](?!\()/g;
export function leftovers(doc) {
  const found = [];
  const look = (v) => {
    if (typeof v === 'string') { found.push(...(v.match(LEFTOVER) || [])); } else if (v && typeof v === 'object') Object.values(v).forEach(look);
  };
  look([doc.headline, doc.summary, doc.description, doc.title, doc.blocks, doc.facts]);
  return [...new Set(found)];
}

// what's missing before a story can be reviewed or go live
export function missingNews(doc) {
  const out = [];
  const c = doc.cover || {};
  if (!doc.headline?.trim()) out.push('a headline');
  if (!doc.summary?.trim()) out.push('a summary');
  if (!doc.description?.trim()) out.push('a description for Google');
  if (!c.src) out.push('a cover photo');
  if (c.layout === 'pair' && !c.second?.src) out.push('the second poster');
  if ((c.src && !c.alt?.trim()) || (c.layout === 'pair' && c.second?.src && !c.second.alt?.trim())) out.push("the cover's alt text");
  if (!(doc.blocks || []).some((b) => b.type === 'p' && b.text?.trim())) out.push('some body text');
  if ((doc.blocks || []).some((b) => (b.type === 'image' && b.src && !b.alt?.trim()) || (b.type === 'photos' && (b.items || []).some((p) => p.src && !p.alt?.trim())))) out.push('alt text for every photo');
  for (const l of leftovers(doc)) out.push(`the real text in place of “${l.length > 60 ? `${l.slice(0, 57)}…` : l}”`);
  return out;
}
