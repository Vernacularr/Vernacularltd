// Shared pieces for campaign forms: the question types, colours, /team columns, and new blanks.
// Used by the public page (src/pages/FormPage.jsx) and the editor in /team (src/team/Forms.jsx).

export const COLOUR_HEX = { purple: '#9A62F7', orange: '#F7561B', cyan: '#16CDEB', yellow: '#FFC21C', green: '#0AA021' };
export const COLOUR_NAMES = { purple: 'Purple', orange: 'Orange', cyan: 'Cyan', yellow: 'Yellow', green: 'Green' };

export const TYPES = {
  short: 'Short answer',
  long: 'Long answer',
  email: 'Email address',
  phone: 'Phone number',
  link: 'Web link',
  dropdown: 'Dropdown (pick one)',
  one: 'Choices (pick one)',
  many: 'Tick boxes (pick any)',
  agree: 'Agreement tick box',
};
export const HAS_OPTIONS = new Set(['dropdown', 'one', 'many']);
export const HAS_PLACEHOLDER = new Set(['short', 'long', 'email', 'phone', 'link']);

// where an answer is filed in /team, so it can be searched and shown in the list
export const KEYS = {
  name: 'Name',
  email: 'Email',
  phone: 'Phone',
  handle: 'Social handle or link',
  platform: 'Platform',
  followers: 'Followers',
  content_type: 'Content type',
  location: 'Location',
  company: 'Company or brand',
  role: 'Role',
};

// which list in /team the answers land in
export const KINDS = { creator: 'Creators', brand: 'Brands', agency: 'Agencies', note: 'Notes' };

export const newId = () => Math.random().toString(36).slice(2, 10);

export const blankQuestion = (type = 'short') => ({
  id: newId(), type, label: '', placeholder: '', required: true,
  ...(HAS_OPTIONS.has(type) ? { options: ['', ''] } : {}),
});

export const blankForm = () => ({
  title: '', intro: '', cta: "Let's Begin", mark: '', colour: 'purple', kind: 'creator', campaign: '', open: true,
  closedNote: 'This form is closed. Thanks for your interest.',
  side: { heading: 'Tell Us About You.', body: '', nudgeTitle: '', nudgeBody: '' },
  privacy: 'We only use these details for this campaign.',
  done: { title: "Thanks. We've Got Your Answers.", body: "Our team will review them and reach out with the next steps." },
  questions: [
    { ...blankQuestion('short'), label: 'Your Name', placeholder: 'Your full name', key: 'name' },
    { ...blankQuestion('email'), label: 'Email Address', placeholder: 'you@example.com', key: 'email' },
  ],
});

// the web address from a title: "Claim your 13th Month" → "claim-your-13th-month"
export const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

// must match form_slug_ok() in supabase/forms.sql
export const RESERVED = ['responses', 'about', 'what-we-do', 'work', 'insights', 'news', 'contact', 'for-brands', 'for-agencies',
  'for-creators', 'privacy', 'team', 'links', 'api', 'img', 'assets', 'fonts', 'creators', 'forms', 'index'];
export const slugOk = (s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s || '') && s.length >= 2 && s.length <= 60 && !RESERVED.includes(s);

// what stops a form going live, in words for the editor
export function problems(doc) {
  const out = [];
  const qs = doc.questions || [];
  if (!String(doc.title || '').trim()) out.push('the page needs a title');
  if (!qs.length) out.push('add at least one question');
  qs.forEach((q, i) => {
    const name = `question ${i + 1}`;
    if (!String(q.label || '').trim()) out.push(`${name} has no wording`);
    if (HAS_OPTIONS.has(q.type) && (q.options || []).filter((o) => String(o).trim()).length < (q.type === 'many' ? 1 : 2)) {
      out.push(`${name} needs ${q.type === 'many' ? 'at least one option' : 'at least two options'}`);
    }
  });
  const keys = qs.map((q) => q.key).filter(Boolean);
  const twice = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
  twice.forEach((k) => out.push(`only one question can be filed as ${KEYS[k] || k}`));
  return out;
}
