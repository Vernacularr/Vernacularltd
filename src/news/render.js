// Turns a news story into its page's HTML. The live site (pages/NewsItem.jsx) and the build step
// that writes the search-ready pages (scripts/prerender.mjs) both use it, so they always match.
import { esc, inline, SITE } from '../insights/render.js';
import { TYPES, PRESS, longDate } from './stories.js';

const pic = (p, cls = '') => `<img${cls ? ` class="${cls}"` : ''} src="${esc(p.src)}" width="${p.w}" height="${p.h}" alt="${esc(p.alt)}" loading="lazy" decoding="async">`;
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

function block(b) {
  if (b.p) return `<p>${inline(b.p)}</p>`;
  if (b.photo) return `<figure class="ni-fig wide">${pic(b.photo)}</figure>`;
  if (b.photos) return `<div class="nw-gal">${b.photos.map((p) => pic(p)).join('')}</div>`;
  if (b.quote) {
    return `<figure class="ni-pull"><span class="ni-av" aria-hidden="true">${esc(initials(b.by))}</span><div><blockquote>${inline(b.quote)}</blockquote>`
      + `<figcaption>${esc(b.by)}${b.role ? `, ${esc(b.role)}` : ''}</figcaption></div></figure>`;
  }
  return '';
}

export function renderStory(s, { prev = null } = {}) {
  const url = `${SITE}/news/${s.slug}`;
  const type = TYPES[s.type];
  const day = longDate(s.date);
  const share = encodeURIComponent(`${s.headline} ${url}`);
  const cover = s.pair
    ? `<div class="nw-pair">${s.pair.map((p, i) => pic(p).replace(' loading="lazy"', i ? ' loading="lazy"' : ' fetchpriority="high"')).join('')}</div>`
    : `<div class="ni-art ni-cover nw-cover">${pic(s.cover).replace(' loading="lazy"', ' fetchpriority="high"')}</div>`;
  return `
<section class="pg-hero dark" data-type="${s.type}" aria-labelledby="it-h">
  <div class="lfield " data-field="" style="--c:#FFC21C" aria-hidden="true"></div>
  <div class="inner">
    <nav class="ni-crumb" aria-label="Breadcrumb"><a href="/news">News</a><span aria-hidden="true">/</span><span>${esc(type)}</span></nav>
    <div class="ni-tagline"><span class="ni-tag mk" data-anchor="">${esc(type)}</span><time class="ni-meta" datetime="${s.date}">${day}</time></div>
    <h1 class="ni-h1 nw-h1 rv" id="it-h">${esc(s.headline)}</h1>
    <p class="ni-sum nw-sum rv">${esc(s.summary)}</p>
    <div class="ni-share" style="margin-top:28px" aria-label="Share this story">
      <button class="btn btn-line ni-sm" type="button" data-copy="url" data-msg="Link copied">Copy link</button>
      <a class="btn btn-line ni-sm" href="https://wa.me/?text=${share}" target="_blank" rel="noopener">WhatsApp</a>
      <a class="btn btn-line ni-sm" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}" target="_blank" rel="noopener">LinkedIn</a>
    </div>
  </div>
</section>
<div class="dark" style="padding-top:clamp(28px,4vw,48px)"><div class="inner ni-coverwrap">${cover}</div></div>
<div class="cream ni-readband">
  <div class="inner ni-read2">
    <div class="ni-body">
      ${s.body.map(block).join('\n      ')}
      ${s.related ? `<p><a class="btn btn-black" href="${esc(s.related.href)}">${esc(s.related.label)} <i aria-hidden="true">→</i></a></p>` : ''}
      <div class="ni-pn">
        ${prev ? `<a href="/news/${prev.slug}"><span>← Previous</span><b>${esc(prev.headline)}</b></a>` : ''}
        <a href="/news"><span>All news →</span><b>See everything we’ve announced</b></a>
      </div>
    </div>
    <aside class="ni-facts" aria-label="At a glance and press">
      <div class="ni-fbox"><h3>At a glance</h3>
        <dl>${s.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>
      <div class="ni-fbox"><h3>Media contact</h3><p style="font-size:15.5px">For interviews, quotes and pictures:<br><a href="mailto:${PRESS.email}">${PRESS.email}</a></p>
        <button class="btn btn-black" type="button" data-copy="${PRESS.email}" data-msg="Email address copied">Copy email address</button></div>
    </aside>
  </div>
</div>`;
}
