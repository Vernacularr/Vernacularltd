// Insights: every published article, newest first. To add one, put its body in
// src/insights/<slug>.html, its cover in public/img/insights/<slug>.jpg, add it here
// and to public/sitemap.xml.
import salesActivation from './sales-activation-vs-brand-building-60-40-rule.html?raw';
import viralTrust from './viral-reach-vs-audience-trust.html?raw';
import culturalPlatforms from './turn-short-term-briefs-into-cultural-platforms.html?raw';

export const AUDIENCES = [
  ['brands', 'For brands'],
  ['agencies', 'For agencies'],
  ['creators', 'For creators'],
];

export const ARTICLES = [
  {
    slug: 'sales-activation-vs-brand-building-60-40-rule',
    title: 'Sales Activation vs. Brand Building: The 60:40 Content Rule · Vernacular',
    headline: 'Sales activation vs brand building: how to balance your content calendar with the 60:40 rule',
    description: 'Discount posts spike orders today, then leave feeds silent tomorrow. See how to balance 60% brand trust and 40% sales activation for lasting growth.',
    audience: 'brands',
    kind: 'Brand growth',
    minutes: 5,
    question: 'Why does our feed go quiet after every sale?',
    answer: "Promos drive today's orders; brand content brings buyers back at full price. Aim for 60% brand, 40% sales.",
    date: '2026-12-02',
    author: { name: 'Samuel Obiora', role: 'Copywriter' },
    coverAlt: '60:40, brand building to sales activation: a tall orange Brand bar beside a shorter grey Sales bar',
    html: salesActivation,
  },
  {
    slug: 'viral-reach-vs-audience-trust',
    title: 'Build audience trust as a creator in Nigeria · Vernacular',
    headline: 'Viral is rented, trust is owned: how to build audience trust as a creator',
    description: 'Viral reach gets you seen, trust keeps you relevant. Ten practical moves Nigerian creators can use to build a loyal audience and win fairer brand deals.',
    audience: 'creators',
    kind: 'Creator playbook',
    minutes: 6,
    question: "My best post got 200,000 views. Why didn't my followers grow?",
    answer: "Views bring strangers once; trust brings them back. Post consistently, own clear topics and track saves and shares.",
    date: '2026-12-02',
    author: { name: 'Samuel Obiora', role: 'Copywriter' },
    coverAlt: 'A creator laughs at comments on his phone, surrounded by posts from his recurring series, while a viral clip that gained only 12 followers fades out',
    html: viralTrust,
  },
  {
    slug: 'turn-short-term-briefs-into-cultural-platforms',
    title: 'Turn Client Briefs Into Cultural Platforms · Vernacular',
    headline: 'How agencies turn short-term client briefs into long-term cultural platforms',
    description: 'Stop re-pitching retainers every quarter. See how agencies turn short-term client briefs into recurring cultural platforms, and scale delivery white-label.',
    audience: 'agencies',
    kind: 'Executive guide',
    minutes: 6,
    question: 'How do we stop re-pitching our retainers every quarter?',
    answer: "Turn one-off briefs into recurring cultural platforms, and use white-label partners for the creator, studio and experiential work.",
    date: '2026-12-02',
    author: { name: 'Samuel Obiora', role: 'Copywriter' },
    coverAlt: 'A Lagos food vendor in an ankara apron holds a tray of small chops, surrounded by posts from a recurring vendor festival, while a one-off promo post fades out',
    html: culturalPlatforms,
  },
];

export const cover = (a) => `/img/insights/${a.slug}.jpg`;
export const audienceName = (key) => AUDIENCES.find(([k]) => k === key)?.[1] || '';
export const fmtDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtShort = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
