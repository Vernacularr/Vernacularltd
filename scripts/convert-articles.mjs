// One-off: turn the three hand-built article pages (src/insights/*.html) into editor documents,
// written to supabase/insights-seed.json, so they can be loaded into the articles table.
import fs from 'node:fs';

const list = JSON.parse(fs.readFileSync('src/insights/articles.json', 'utf8'));
const unent = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
// inline HTML to the editor's marks
const md = (h) => unent(String(h || '')
  .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (m, u, t) => `[${t}](${u})`)
  .replace(/<(strong|b)>([\s\S]*?)<\/\1>/g, '**$2**')
  .replace(/<em>([\s\S]*?)<\/em>/g, '*$1*')
  .replace(/<i aria-hidden="true">→<\/i>/g, '')
  .replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const inner = (h, tag) => { const m = h.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return m ? m[1] : ''; };
const all = (h, tag) => [...h.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);

// split a run of HTML into its top-level elements
function children(html) {
  const out = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    const m = html.slice(lt).match(/^<([a-z0-9]+)([^>]*)>/i);
    if (!m) { i = lt + 1; continue; }
    const tag = m[1].toLowerCase();
    let depth = 0, j = lt;
    const re = new RegExp(`<(/?)${tag}(\\s[^>]*)?>`, 'gi');
    re.lastIndex = lt;
    let mm;
    while ((mm = re.exec(html))) { depth += mm[1] ? -1 : 1; if (depth === 0) { j = re.lastIndex; break; } }
    out.push({ tag, attrs: m[2], html: html.slice(lt, j), body: html.slice(lt + m[0].length, j - tag.length - 3) });
    i = j;
  }
  return out;
}
let n = 0;
const id = () => `b${++n}`;

function blocks(body) {
  const out = [];
  for (const el of children(body)) {
    const cls = (el.attrs.match(/class="([^"]*)"/) || [])[1] || '';
    if (el.tag === 'p') out.push({ id: id(), type: 'p', text: md(el.body) });
    else if (el.tag === 'h2') out.push({ id: id(), type: 'h2', text: md(el.body) });
    else if (el.tag === 'h3') out.push({ id: id(), type: 'h3', text: md(el.body) });
    else if (el.tag === 'ol' && cls === 'ni-glance') out.push({ id: id(), type: 'glance', items: all(el.body, 'li').map(md) });
    else if (el.tag === 'ul' && cls === 'ni-layers') out.push({ id: id(), type: 'layers', items: all(el.body, 'li').map((li) => ({ title: md(inner(li, 'strong')), text: md(inner(li, 'span')) })) });
    else if (el.tag === 'ul' || el.tag === 'ol') out.push({ id: id(), type: 'list', numbered: el.tag === 'ol', items: all(el.body, 'li').map(md) });
    else if (cls === 'ni-brief') out.push({ id: id(), type: 'brief', items: children(el.body).map((d) => ({ label: md(inner(d.html, 'b')), text: md(inner(d.html, 'span')) })) });
    else if (cls === 'ni-split') {
      const [a, b] = children(el.body).map((d) => ({ big: md(inner(d.html, 'b')), title: md(inner(d.html, 'h4')), text: md(inner(d.html, 'p')) }));
      out.push({ id: id(), type: 'split', a, b });
    } else if (cls === 'ni-proof') {
      const p = inner(el.body, 'p');
      out.push({ id: id(), type: 'proof', big: md(inner(el.body, 'b')), lead: md(inner(p, 'strong')), text: md(p.replace(/<strong>[\s\S]*?<\/strong>/, '')) });
    } else if (cls === 'ni-pull') out.push({ id: id(), type: 'pull', text: md(inner(el.body, 'blockquote')) });
    else if (cls === 'ni-voice') {
      const q = inner(el.body, 'blockquote');
      out.push({ id: id(), type: 'voice', label: md(inner(q, 'b')), text: md(q.replace(/<b>[\s\S]*?<\/b>/, '')) });
    } else if (cls === 'ni-fnote') out.push({ id: id(), type: 'note', title: md(inner(el.body, 'h3')), text: all(el.body, 'p').map(md).join('\n\n') });
    else if (cls === 'ni-mid') {
      const p = inner(el.body, 'p');
      const a = el.body.match(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/);
      out.push({ id: id(), type: 'mid', title: md(inner(p, 'b')), text: md(p.replace(/<b>[\s\S]*?<\/b>/, '')), button: a ? md(a[2]) : '', link: a && a[1] !== '#join' ? a[1] : '' });
    } else if (cls === 'ni-faq') out.push({ id: id(), type: 'faq', items: all(el.body, 'details').map((d) => ({ q: md(inner(d, 'summary').replace(/<span[\s\S]*?<\/span>/, '')), a: all(d, 'p').map(md).join('\n\n') })) });
    else if (cls === 'ni-endcta') {
      const a = el.body.match(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/);
      out.push({ id: id(), type: 'end', title: md(inner(el.body, 'h3')), text: all(el.body, 'p').map(md).join('\n\n'), button: a ? md(a[2]) : '', link: a ? a[1] : '' });
    } else throw new Error(`Unknown block: <${el.tag} class="${cls}">`);
  }
  return out;
}

const seed = list.map((a) => {
  const html = fs.readFileSync(`src/insights/${a.slug}.html`, 'utf8');
  const body = html.slice(html.indexOf('<div class="ni-body">') + 21, html.lastIndexOf('</div>\n  </div>\n</div>'));
  const bg = (html.match(/ni-cover"[^>]*style="background:([^"]+)"/) || [])[1];
  return {
    slug: a.slug,
    doc: {
      headline: a.headline, title: a.title.replace(/ · Vernacular$/, ''), description: a.description, audience: a.audience, kind: a.kind,
      question: a.question, answer: a.answer, author: a.author, date: a.date, minutes: a.minutes,
      cover: { mode: 'upload', src: `/img/insights/${a.slug}.jpg`, alt: a.coverAlt, bg },
      blocks: blocks(body.trim()),
    },
  };
});
fs.writeFileSync('supabase/insights-seed.json', JSON.stringify(seed, null, 1));
console.log(seed.map((s) => `${s.slug}: ${s.doc.blocks.length} blocks`).join('\n'));
