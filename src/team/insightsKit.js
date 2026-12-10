// Insights editor: the blocks a writer can add, the cover builder's options, and picture handling.
import { coverSvg, COLOURS, CATEGORIES } from './covers.js';
import { slugify } from '../insights/render.js';

export const AUDIENCE = [['brands', 'Brands'], ['agencies', 'Agencies'], ['creators', 'Creators']];
export const KINDS = ['Brand growth', 'Creator playbook', 'Executive guide', 'Point of view', 'Case story', 'Data and benchmarks'];

// every element the articles use, in the order the "Add" menu shows them
export const BLOCKS = {
  p: { label: 'Paragraph', group: 'Text', make: () => ({ text: '' }) },
  h2: { label: 'Section heading', group: 'Text', hint: 'Starts a section. Listed under "In this piece".', make: () => ({ text: '' }) },
  h3: { label: 'Subheading', group: 'Text', make: () => ({ text: '' }) },
  list: { label: 'List', group: 'Text', hint: 'Bullets or numbers', make: () => ({ numbered: false, items: [''] }) },
  pull: { label: 'Pull quote', group: 'Highlights', hint: 'One line worth repeating, with the V mark', make: () => ({ text: '' }) },
  voice: { label: 'Creator voice', group: 'Highlights', hint: 'A quote from someone in our network', make: () => ({ label: "Creator perspective, from Vernacular's creator network", text: '' }) },
  proof: { label: 'Big number', group: 'Highlights', hint: 'One figure and what it means', make: () => ({ big: '', lead: '', text: '' }) },
  note: { label: 'Field note', group: 'Highlights', hint: 'A boxed aside with its own title', make: () => ({ title: 'Field note: ', text: '' }) },
  split: { label: 'Two-column split', group: 'Cards', hint: 'Two figures side by side, like 60% and 40%', make: () => ({ a: { big: '', title: '', text: '' }, b: { big: '', title: '', text: '' } }) },
  layers: { label: 'Stages', group: 'Cards', hint: 'Short titled steps, like before, during, after', make: () => ({ items: [{ title: '', text: '' }, { title: '', text: '' }] }) },
  brief: { label: 'Brief card', group: 'Cards', hint: 'Labels with an answer each', make: () => ({ items: [{ label: '', text: '' }, { label: '', text: '' }] }) },
  glance: { label: 'At a glance', group: 'Cards', hint: 'A numbered summary of the piece', make: () => ({ items: ['', ''] }) },
  faq: { label: 'Questions', group: 'Cards', hint: 'Questions that open to show the answer', make: () => ({ items: [{ q: '', a: '' }] }) },
  image: { label: 'Picture', group: 'Media', hint: 'A picture with a caption', make: () => ({ src: '', alt: '', caption: '', wide: false }) },
  mid: { label: 'Call to action, mid-piece', group: 'Calls to action', hint: 'A short nudge between sections', make: () => ({ title: '', text: '', button: '', link: '#next-step' }) },
  end: { label: 'Call to action, closing', group: 'Calls to action', hint: 'The box that ends the piece', make: () => ({ title: '', text: '', button: '', link: '/contact' }) },
};
export const GROUPS = ['Text', 'Highlights', 'Cards', 'Media', 'Calls to action'];
export const LINKS = [['/contact', 'Contact page'], ['/for-brands', 'For brands page'], ['/for-agencies', 'For agencies page'], ['/for-creators', 'For creators page'], ['#next-step', 'The closing call to action']];

export const newBlock = (type) => ({ id: Math.random().toString(36).slice(2, 10), type, ...BLOCKS[type].make() });

export const blankDoc = (author) => ({
  headline: '', title: '', description: '', audience: 'brands', kind: '', question: '', answer: '',
  author: { name: author || '', role: '' },
  cover: { mode: 'build', spec: { comp: 'scene' }, alt: '' },
  blocks: [newBlock('p')],
});

// a web address from the headline: short, lower case, no little words at the ends
export const slugFrom = (headline) => slugify(headline).split('-').filter(Boolean).slice(0, 9).join('-').replace(/^(the|a|an)-/, '') || 'untitled';

// sorted-key comparison, so the live copy and the working copy compare by content
const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => v[k] !== undefined && k !== 'updated').sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
    : JSON.stringify(v));
export const sameDoc = (a, b) => stable(a) === stable(b);

// ── Covers, from the Vernacular Editorial Imagery system ────────────────────────────────────
export const COMPOSITIONS = [
  ['scene', 'Scene', 'The default. People from the article acting out its idea, drawn in our illustration style.'],
  ['feed', 'Feed', 'About content or what audiences do online: one person among two or three posts that tell the argument.'],
  ['spotlight', 'Spotlight', 'A real Vernacular photo of the person or place at the heart of the piece, cropped by the shape.'],
  ['measure', 'Measure', 'One number at its heart.'],
  ['statement', 'Statement', 'An argument you can say in five words or fewer. Use rarely.'],
  ['chorus', 'Chorus', 'Community, networks, many voices: the shape repeated, one to three lit.'],
  ['object', 'Object', 'Playbooks and how-tos: one object from the library on the shape.'],
];
// which grounds each composition allows (the first is the default)
export const GROUNDS = { scene: ['alabaster'], object: ['alabaster', 'black'], spotlight: ['black', 'alabaster'], statement: ['black'], chorus: ['black', 'alabaster'], measure: ['black', 'alabaster'], feed: ['colour'] };
export const OBJECT_NAMES = { megaphone: 'Megaphone', billboard: 'Billboard', bag: 'Shopping bag', ringlight: 'Ring light', camera: 'Camera', contract: 'Contract', clipboard: 'Clipboard', chat: 'Chat', coins: 'Coins', pricetag: 'Price tag', magnifier: 'Magnifier' };
export const STARTER = { brands: 'megaphone', creators: 'ringlight', agencies: 'contract' };

export const accentOf = (cat) => CATEGORIES[cat]?.col || COLOURS.orange;
export const accentName = { brands: 'orange', creators: 'electric purple', agencies: 'cyan' };

// the spec the cover renderer takes, from what the writer chose
export function coverSpec(doc) {
  const s = doc.cover?.spec || {};
  const cat = CATEGORIES[doc.audience] ? doc.audience : 'brands';
  const comp = s.comp || 'scene';
  const ground = GROUNDS[comp]?.includes(s.ground) ? s.ground : GROUNDS[comp]?.[0];
  const spec = { cat, comp, ground };
  if (comp === 'scene') {
    spec.art = s.art;
    // the figures stand on the bottom edge; size and left-right position are the writer's
    const k = s.artScale || 1, w = 520 * k, h = 600 * k;
    spec.artBox = [s.artX ?? 380, 675 - h, w, h];
  }
  if (comp === 'object') spec.illo = s.illo || STARTER[cat];
  if (comp === 'spotlight') { spec.photo = s.photo || ''; spec.pos = s.pos; }
  if (comp === 'statement') spec.phrase = s.phrase || 'Say it in five words.';
  if (comp === 'chorus') { spec.photos = (s.photos || []).filter(Boolean); spec.lit = spec.photos.length ? [7, 11, 3].slice(0, spec.photos.length) : [7]; }
  if (comp === 'measure') { spec.figure = s.figure || '0'; spec.caption = s.caption || 'what the number means'; }
  if (comp === 'feed') { spec.person = s.person; spec.posts = (s.posts || []).filter((p) => p.title?.trim()); }
  return spec;
}
export const previewSvg = (doc) => coverSvg(coverSpec(doc));
export const specKey = (doc) => JSON.stringify(coverSpec(doc));

// what to tell Claude (with Figma) to draw, following the illustration rules in the imagery system
export function illustrationPrompt(doc, moment, kind = 'scene') {
  const cat = CATEGORIES[doc.audience] ? doc.audience : 'brands';
  const hex = accentOf(cat);
  const what = moment?.trim() || '[describe the moment from the article: who is there, what they are doing]';
  const person = kind === 'feed' ? ' One person only, full body or waist up, standing, centred, facing the viewer.' : '';
  return `Flat editorial illustration, bold uniform black outlines, simplified shapes, white and off-white fills with a single bright ${accentName[cat]} (${hex}) accent colour, no gradients, no shading, no other colours. ${what}.${person} Simplified faces with small dot eyes and simple noses. Expression through pose and gesture, natural rather than exaggerated. Human, contemporary and culturally aware. Clean pure white background. No text, no letters, no logos.

Vernacular Editorial Imagery rules for this cover (${CATEGORIES[cat].name}, ${kind === 'feed' ? 'Feed' : 'Scene'}):
- One accent only: ${accentName[cat]} ${hex}. Never a second accent colour.
- Check every hand and face at full size; redo anything faulty. Remove any logo the model adds.
- Export as a PNG with the white background cut out (transparent), at least 1600px on the long side.`;
}

// ── Pictures ────────────────────────────────────────────────────────────────────────────────
const readAsDataUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
const loadImage = (src) => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error("That picture couldn't be opened.")); i.src = src; });
const toBlob = (canvas, type, q) => new Promise((ok) => canvas.toBlob(ok, type, q));

// shrink a picture before upload; keeps transparency for PNG cut-outs
export async function preparePicture(file, { max = 2000, keepPng = false } = {}) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP picture.');
  const img = await loadImage(await readAsDataUrl(file));
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  const png = keepPng && file.type === 'image/png';
  const x = c.getContext('2d');
  if (!png) { x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(img, 0, 0, c.width, c.height);
  const blob = await toBlob(c, png ? 'image/png' : 'image/jpeg', 0.86);
  return { blob, w: c.width, h: c.height, ext: png ? 'png' : 'jpg' };
}

// Outfit, embedded so the cover's label draws in the brand font inside the exported picture
let fontCss = null;
async function embeddedFont() {
  if (fontCss !== null) return fontCss;
  try {
    const css = await (await fetch('https://fonts.googleapis.com/css2?family=Outfit:wght@500;600;700&display=swap')).text();
    const faces = css.split('@font-face').slice(1).filter((f) => /U\+0000-00FF/.test(f));
    const out = [];
    for (const f of faces) {
      const url = (f.match(/url\(([^)]+)\)/) || [])[1];
      const weight = (f.match(/font-weight:\s*(\d+)/) || [])[1];
      if (!url) continue;
      out.push(`@font-face{font-family:'Outfit';font-weight:${weight};src:url(${await readAsDataUrl(await (await fetch(url)).blob())}) format('woff2')}`);
    }
    fontCss = out.join('');
  } catch { fontCss = ''; }
  return fontCss;
}

// draw the cover as pictures: the 2400 x 1350 hero and the 1200 x 630 share picture (centre crop)
export async function exportCover(doc) {
  let svg = previewSvg(doc);
  // pictures inside the cover have to travel inside it
  const hrefs = [...new Set([...svg.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&')).filter((u) => !u.startsWith('data:') && !u.startsWith('#')))];
  for (const u of hrefs) {
    const data = await readAsDataUrl(await (await fetch(u)).blob());
    svg = svg.split(`href="${u.replace(/&/g, '&amp;')}"`).join(`href="${data}"`).split(`href="${u}"`).join(`href="${data}"`);
  }
  const font = await embeddedFont();
  svg = svg.replace('<defs>', `<defs><style>${font}</style>`).replace('style="display:block;width:100%;height:auto"', 'width="1200" height="675"');
  const img = await loadImage(URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
  const draw = async (w, h, cropY) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    const scale = w / 1200;
    x.drawImage(img, 0, -cropY * scale, 1200 * scale, 675 * scale);
    return toBlob(c, 'image/jpeg', 0.9);
  };
  return { hero: await draw(2400, 1350, 0), og: await draw(1200, 630, 22.5) };
}
