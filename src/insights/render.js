// Turns an article (its details and its list of blocks) into the page's HTML.
// One renderer for everything: the live site, the private preview link, the editor's preview
// and the build step that writes the search-ready pages (scripts/prerender.mjs runs it in Node).
// Writers type plain text with three marks: **bold**, *italic* and [link text](address).

export const SITE = 'https://www.vernacularltd.com';
export const AUD = { brands: 'For brands', agencies: 'For agencies', creators: 'For creators' };
// the cover's backing colour while the picture loads, per audience
export const AUD_BG = { brands: '#171715', agencies: '#12D1EB', creators: '#925CF8' };

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// links may go to our own pages, an anchor in the piece, the web or an email address
const safeHref = (u) => {
  const v = String(u || '').trim();
  return /^(https?:\/\/|\/|#|mailto:)/i.test(v) ? v : '';
};

export function inline(text) {
  let s = esc(text);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
    const href = safeHref(u.replace(/&amp;/g, '&'));
    if (!href) return t;
    const ext = /^https?:/i.test(href) && !href.startsWith(SITE);
    return `<a href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}
// several paragraphs, split on blank lines
const paras = (text) => String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${inline(p)}</p>`).join('');

export const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
export const plain = (text) => String(text || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*+/g, '');

// every bit of readable text in the blocks, for the reading time and the search fallback
function blockText(b) {
  const parts = [];
  const add = (...v) => parts.push(...v.filter(Boolean).map(plain));
  switch (b.type) {
    case 'p': case 'h2': case 'h3': case 'pull': add(b.text); break;
    case 'list': case 'glance': add(...(b.items || [])); break;
    case 'layers': (b.items || []).forEach((i) => add(i.title, i.text)); break;
    case 'brief': (b.items || []).forEach((i) => add(i.label, i.text)); break;
    case 'split': [b.a, b.b].forEach((c) => c && add(c.big, c.title, c.text)); break;
    case 'proof': add(b.big, b.lead, b.text); break;
    case 'voice': add(b.label, b.text); break;
    case 'note': add(b.title, b.text); break;
    case 'mid': case 'end': add(b.title, b.text, b.button); break;
    case 'faq': (b.items || []).forEach((i) => add(i.q, i.a)); break;
    case 'image': add(b.caption); break;
    default:
  }
  return parts.join(' ');
}
export function readingMinutes(doc) {
  if (Number(doc.minutes) > 0) return Number(doc.minutes); // set by hand in the editor
  const words = [doc.question, doc.answer, ...(doc.blocks || []).map(blockText)].join(' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

// section ids for the headings, unique within the piece; the end call to action gets its own
export function anchors(blocks) {
  const used = new Set();
  const ids = {};
  for (const b of blocks || []) {
    if (b.type !== 'h2' && b.type !== 'end') continue;
    let base = b.type === 'end' ? 'next-step' : slugify(b.text) || 'section';
    if (b.type === 'h2') base = base.split('-').slice(0, 4).join('-');
    let id = base, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    ids[b.id] = id;
  }
  return ids;
}

export function block(b, ids) {
  const items = (b.items || []).filter((i) => (typeof i === 'string' ? i.trim() : Object.values(i).some((v) => String(v || '').trim())));
  switch (b.type) {
    case 'p': return b.text?.trim() ? paras(b.text) : '';
    case 'h2': return b.text?.trim() ? `<h2 id="${ids[b.id]}">${inline(b.text)}</h2>` : '';
    case 'h3': return b.text?.trim() ? `<h3>${inline(b.text)}</h3>` : '';
    case 'list': {
      if (!items.length) return '';
      const tag = b.numbered ? 'ol' : 'ul';
      return `<${tag}>${items.map((i) => `<li>${inline(i)}</li>`).join('')}</${tag}>`;
    }
    case 'glance': return items.length ? `<ol class="ni-glance">${items.map((i) => `<li>${inline(i)}</li>`).join('')}</ol>` : '';
    case 'layers': return items.length ? `<ul class="ni-layers">${items.map((i) => `<li><strong>${inline(i.title)}</strong><span>${inline(i.text)}</span></li>`).join('')}</ul>` : '';
    case 'brief': return items.length ? `<div class="ni-brief">${items.map((i) => `<div><b>${inline(i.label)}</b><span>${inline(i.text)}</span></div>`).join('')}</div>` : '';
    case 'split': {
      const col = (c, cls) => `<div class="${cls}"><b>${esc(c?.big)}</b><h4>${inline(c?.title)}</h4><p>${inline(c?.text)}</p></div>`;
      return `<div class="ni-split">${col(b.a, 't')}${col(b.b, 's')}</div>`;
    }
    case 'proof': return `<div class="ni-proof"><b>${esc(b.big)}</b><p>${b.lead ? `<strong>${inline(b.lead)}</strong> ` : ''}${inline(b.text)}</p></div>`;
    case 'pull': return b.text?.trim() ? `<figure class="ni-pull"><span class="ni-av" aria-hidden="true">V</span><blockquote>${inline(b.text)}</blockquote></figure>` : '';
    case 'voice': return b.text?.trim() ? `<figure class="ni-voice"><span class="ni-av" aria-hidden="true">${esc((b.label || 'C').replace(/^[^A-Za-z]*/, '')[0]?.toUpperCase() || 'C')}</span><blockquote>${b.label ? `<b>${inline(b.label)}</b>` : ''}${inline(b.text)}</blockquote></figure>` : '';
    case 'note': return `<aside class="ni-fnote" aria-label="Field note">${b.title ? `<h3>${inline(b.title)}</h3>` : ''}${paras(b.text)}</aside>`;
    case 'mid': {
      const href = safeHref(b.link) || '#next-step';
      return `<aside class="ni-mid" aria-label="${esc(plain(b.title) || 'Next step')}"><p><b>${inline(b.title)}</b>${inline(b.text)}</p>${b.button ? `<a class="btn" href="${esc(href)}">${esc(b.button)}</a>` : ''}</aside>`;
    }
    case 'faq': return items.length ? `<div class="ni-faq">${items.map((i) => `<details><summary>${inline(i.q)}<span aria-hidden="true">+</span></summary>${paras(i.a)}</details>`).join('')}</div>` : '';
    case 'image': {
      if (!b.src) return '';
      return `<figure class="ni-fig${b.wide ? ' wide' : ''}"><img src="${esc(b.src)}" alt="${esc(b.alt)}" loading="lazy"${Number(b.w) > 0 && Number(b.h) > 0 ? ` width="${Number(b.w)}" height="${Number(b.h)}"` : ''}>${b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : ''}</figure>`;
    }
    case 'end': {
      const href = safeHref(b.link);
      return `<div class="ni-endcta" id="${ids[b.id]}">${b.title ? `<h3>${inline(b.title)}</h3>` : ''}${paras(b.text)}${b.button && href ? `<div class="ni-acts"><a class="btn btn-cream" href="${esc(href)}">${esc(b.button)} <i aria-hidden="true">→</i></a></div>` : ''}</div>`;
    }
    default: return '';
  }
}

const fmtDay = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

// the whole article: header, cover, contents list and body
export function renderArticle(doc, slug) {
  const aud = AUD[doc.audience] ? doc.audience : 'brands';
  const url = `${SITE}/insights/${slug || ''}`;
  const blocks = doc.blocks || [];
  const ids = anchors(blocks);
  const toc = blocks.filter((b) => b.type === 'h2' && b.text?.trim() && b.toc !== false);
  const share = encodeURIComponent(plain(doc.headline));
  const minutes = readingMinutes(doc);
  const author = doc.author || {};
  const date = doc.date || '';
  const cover = doc.cover || {};

  const head = `<section class="pg-hero dark" data-aud="${aud}" aria-labelledby="ar-h">
  <div class="inner">
    <nav class="ni-crumb" aria-label="Breadcrumb"><a href="/insights">Insights</a><span aria-hidden="true">/</span><span>${AUD[aud]}</span></nav>
    <div class="ni-tagline"><span class="ni-tag">${AUD[aud]}</span><span class="ni-meta">${doc.kind ? `${esc(doc.kind)}, ` : ''}${minutes} min read</span></div>
    <h1 class="ni-h1 rv" id="ar-h">${inline(doc.headline)}</h1>
    ${doc.question || doc.answer ? `<div class="ni-answer rv" aria-label="The short answer">
      ${doc.question ? `<p class="ni-bq">${inline(doc.question)}</p>` : ''}
      <div class="ni-ba"><span class="ni-av" aria-hidden="true">V</span>
        <div class="ni-bub"><b>The short answer</b>${inline(doc.answer)}</div></div>
    </div>` : ''}
    <div class="ni-byline">
      <div class="ni-who"><span class="ni-ph" aria-hidden="true">${esc(initials(author.name))}</span><div><b>${esc(author.name)}</b><span class="ni-meta">${author.role ? `${esc(author.role)}, Vernacular. ` : ''}${date ? `Published <time datetime="${esc(date)}">${fmtDay(date)}</time>` : 'Not published yet'}</span></div></div>
      <div class="ni-share" aria-label="Share this article">
        <button class="btn btn-line ni-sm" type="button" data-copy="url">Copy link</button>
        <a class="btn btn-line ni-sm" href="https://wa.me/?text=${share}%20${encodeURIComponent(url)}" target="_blank" rel="noopener">WhatsApp</a>
        <a class="btn btn-line ni-sm" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}" target="_blank" rel="noopener">LinkedIn</a>
        <a class="btn btn-line ni-sm" href="https://x.com/intent/post?text=${share}&amp;url=${encodeURIComponent(url)}" target="_blank" rel="noopener">X</a>
      </div>
    </div>
  </div>
</section>`;

  const coverHtml = cover.src
    ? `<div class="dark"><div class="inner ni-coverwrap"><div class="ni-art ni-cover" data-aud="${aud}" style="background:${esc(cover.bg || AUD_BG[aud])}"><img src="${esc(cover.src)}" width="2400" height="1350" alt="${esc(cover.alt)}"></div></div></div>`
    : '';

  const body = `<div class="cream ni-readband">
  <div class="inner ni-read">
    ${toc.length ? `<nav class="ni-toc" aria-label="In this piece"><p>In this piece</p>
      ${toc.map((b) => `<a href="#${ids[b.id]}">${esc(plain(b.tocLabel || b.text))}</a>`).join('')}
      <div class="ni-prog" aria-hidden="true"><i></i></div></nav>` : ''}
    <div class="ni-body">
      ${blocks.map((b) => block(b, ids)).filter(Boolean).join('\n      ')}
    </div>
  </div>
</div>`;

  return `${head}\n${coverHtml}\n${body}`;
}

// the details the site lists show, from an article
export function summaryOf(doc, slug, publishedAt) {
  return {
    slug,
    title: doc.title?.trim() ? `${doc.title.trim()} · Vernacular` : `${plain(doc.headline)} · Vernacular`,
    headline: plain(doc.headline),
    description: doc.description || '',
    audience: AUD[doc.audience] ? doc.audience : 'brands',
    kind: doc.kind || '',
    minutes: readingMinutes(doc),
    question: plain(doc.question),
    answer: plain(doc.answer),
    date: doc.date || (publishedAt || '').slice(0, 10),
    author: { name: doc.author?.name || '', role: doc.author?.role || '' },
    cover: doc.cover?.src || '',
    coverAlt: doc.cover?.alt || '',
  };
}

// what's missing before an article can be reviewed or go live
export function missing(doc) {
  const out = [];
  if (!doc.headline?.trim()) out.push('a headline');
  if (!doc.description?.trim()) out.push('a description for Google');
  if (!doc.cover?.src) out.push('a cover');
  if (doc.cover?.src && !doc.cover?.alt?.trim()) out.push("the cover's alt text");
  if (!(doc.blocks || []).some((b) => b.type === 'p' && b.text?.trim())) out.push('some body text');
  if (!doc.author?.name?.trim()) out.push("the author's name");
  return out;
}
