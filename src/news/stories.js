// News: announcements from Vernacular, newest first. Each story is written here from its approved
// Google Doc. The site (pages/News.jsx, pages/NewsItem.jsx) and the build step that writes the
// search-ready pages (scripts/prerender.mjs) both read this file, so it stays plain JavaScript.
//
// Body blocks: { p } a paragraph (**bold**, *italic*, [text](address) work), { photos: [...] } a row
// of pictures, { photo } one wide picture, { quote, by } a pull quote. Pictures live in public/img/news.

export const TYPES = {
  launch: 'Launch',
  client: 'Client win',
  team: 'Team',
  press: 'Press and awards',
  merger: 'Merger',
};
// the filter labels on the News page
export const TYPE_PLURAL = { launch: 'Launches', client: 'Client wins', team: 'Team', press: 'Press and awards', merger: 'Mergers' };

const img = (name) => `/img/news/${name}`;

export const STORIES = [
  {
    slug: 'vernacular-leads-creator-rollout-sun-king-ez3-series',
    type: 'launch',
    date: '2026-12-10',
    headline: 'Vernacular Leads Creator Rollout for Sun King’s New EZ3 Smartphone Series',
    summary: 'Sun King unveiled the EZ 3 and EZ 3 Pro smartphones at a launch event in Ikeja, Lagos. As the brand’s creator rollout partner, Vernacular led creator selection, creative direction, agreements, and on-ground launch coordination.',
    seoTitle: 'Vernacular Leads Creator Rollout for Sun King’s EZ3 Series',
    description: 'Sun King launched the EZ 3 and EZ 3 Pro smartphones in Lagos, Nigeria. See how Vernacular led creator selection, direction, and on-ground rollout.',
    keywords: 'Sun King EZ3 Series Nigeria, Sun King EZ 3 Pro launch Lagos, Vernacular creator rollout, influencer campaign agency Nigeria, The Easy Choice Sun King',
    cover: { src: img('sun-king-ez3-cover.jpg'), w: 2000, h: 1333, alt: 'EZ 3 and EZ 3 Pro smartphones on display under the Sun King sign at the launch event in Ikeja, Lagos.' },
    share: img('sun-king-ez3-share.jpg'),
    body: [
      { p: 'Sun King has officially launched the EZ3 Series in Nigeria, introducing the EZ 3 and EZ 3 Pro smartphones at a product launch event in Ikeja, Lagos, on December 9, 2026.' },
      { p: 'Sun King has earned its place as one of the largest off-grid solar manufacturers across Africa and Asia by building reliable products that millions of people depend on every day. Now, the company is channeling that same manufacturing muscle and flexible pay-as-you-go model into designing and manufacturing its own smartphones.' },
      { p: 'Built around “The Easy Choice,” the lineup combines everyday smartphone essentials with an accessible payment plan requiring one deposit to start, followed by small weekly payments.' },
      { photos: [
        { src: img('sun-king-ez3-1.jpg'), w: 933, h: 1400, alt: 'A guest photographs an EZ3 phone on its stand at the launch.' },
        { src: img('sun-king-ez3-2.jpg'), w: 1400, h: 933, alt: 'Hands holding an EZ 3 phone during the hands-on session.' },
        { src: img('sun-king-ez3-3.jpg'), w: 1400, h: 933, alt: 'A guest tries an EZ 3 Pro on the lit display table.' },
      ] },
      { p: 'In place of a standard technical briefing, Sun King turned the evening into a lively, runway-style feature showcase. The brand spotlighted four everyday priorities for Nigerian smartphone users: generous storage so people no longer have to delete files to make space, all-day battery life, a sleek modern design, and smooth, reliable performance. Sun King’s regional, PayGo, and Nigerian leadership teams joined financing partners on stage alongside invited creators and guests to mark the official unveiling.' },
      { photo: { src: img('sun-king-ez3-4.jpg'), w: 1400, h: 933, alt: 'Models walk the runway-style feature showcase, with the storage feature on screen behind them.' } },
      { p: 'To introduce the EZ3 Series to audiences across Nigeria, Sun King tapped Vernacular as its agency partner for the creator launch. Vernacular managed the creator program from end to end—selecting the right voices, shaping campaign briefs and content direction, handling talent agreements, and coordinating creators on the ground at the Ikeja launch. This brought in popular creators, including top tech reviewer Kagan Tech.' },
      { photos: [
        { src: img('sun-king-ez3-5.jpg'), w: 1400, h: 933, alt: 'A creator holds up an EZ3 phone against the yellow Sun King backdrop.' },
        { src: img('sun-king-ez3-6.jpg'), w: 933, h: 1400, alt: 'A creator smiles at the EZ3 phone in her hand.' },
        { src: img('sun-king-ez3-7.jpg'), w: 933, h: 1400, alt: 'A creator looks over an EZ3 phone at the display table.' },
      ] },
      { p: 'The EZ3 Series is built to solve the everyday trade-offs Nigerian smartphone users face: running out of storage space, worrying about battery life during long workdays, or paying steep lump-sum prices for dependable speed and design. Bringing trusted tech and lifestyle creators into the launch grounded the phones in real, everyday usability rather than spec-sheet jargon.' },
      { quote: 'People don’t believe ads as much as they believe the voices they already follow. With the EZ3 Series, our focus is on creators whose audiences trust them, showing how the phones fit into real, everyday life.', by: 'Mary Onoja', role: 'Brand Manager, Vernacular' },
    ],
    facts: [
      ['Launch event', 'December 9, 2026'],
      ['Location', 'Ikeja, Lagos, Nigeria'],
      ['Brand partner', 'Sun King'],
      ['Products launched', 'EZ3 Series (EZ 3 and EZ 3 Pro smartphones)'],
      ['Campaign positioning', '“The Easy Choice”: everyday features with one starting deposit and convenient small weekly payments'],
      ['Vernacular scope', 'Creator selection, campaign briefs and content direction, agreement management, and on-ground launch coordination'],
      ['Rollout status', 'Creator content rolling out post-launch across Nigeria'],
    ],
  },
  {
    slug: 'indrive-reaches-over-one-million-players-lagos-life',
    type: 'launch',
    date: '2026-12-10',
    headline: 'inDrive Reaches Over One Million Players in Lagos Life Cultural Integration',
    summary: 'Six-week campaign results compiled on December 4, 2026, show that inDrive reached more than one million players inside the Nigerian mobile game Lagos Life and climbed to become the game’s top hired ride.',
    seoTitle: 'inDrive Reaches 1M+ Players in Lagos Life Integration',
    description: 'Six-week results show inDrive reached over one million players inside Nigerian mobile game Lagos Life and ranked as its top hired ride.',
    keywords: 'inDrive Lagos Life results, inDrive Nigeria campaign, Lagos Life brand integration, Vernacular cultural marketing, gaming brand partnership Nigeria',
    // two portrait posters, shown side by side
    pair: [
      { src: img('lagos-life-cabs.jpg'), w: 1080, h: 1350, alt: 'In-game view of branded inDrive cabs in Lagos Life traffic, with the line “One of these cabs is not like the others. Find it.”' },
      { src: img('lagos-life-phone.jpg'), w: 1080, h: 1350, alt: 'A phone showing Lagos Life, with the line “Yes, every cab in Lagos Life is now an inDrive cab.”' },
    ],
    share: img('lagos-life-share.jpg'),
    body: [
      { p: 'Newly compiled six-week results from the integration between mobility platform inDrive and Nigerian smash hit mobile game Lagos Life show that more than one million unique players encountered the brand between late October and December 4, 2026.' },
      { p: 'Lagos Life is a popular Nigerian mobile game built around everyday city living in Lagos. Players live in the city and navigate familiar streets, airport routes, and bus stops using local transport options like danfo, keke, okada, and hired rides.' },
      { p: 'Facilitated by Vernacular and amplified through Nigerian creators, the collaboration wove inDrive directly into the daily rhythm of the virtual city rather than relying on banner ads. Players spotted branded inDrive cabs in traffic, passed airport taxi signs and bus-stop posters, and tapped in-game controls to negotiate trip fares just as they do on the real app.' },
      { p: 'By the close of the six-week tracking window, nearly 300,000 players had taken over one million virtual inDrive trips, with more than six in ten riders coming back for repeat journeys. Inside the game’s transport menu, inDrive rose to become the number-one hired ride ahead of familiar local options including danfo, keke, and okada.' },
    ],
    facts: [
      ['Announced', 'December 10, 2026'],
      ['Tracking window', 'October 24 – December 4, 2026 (6 weeks)'],
      ['Partners', 'inDrive × Lagos Life (facilitated and amplified with Vernacular)'],
      ['Unique players reached', '1 million plus'],
      ['Virtual rides completed', '1 million plus'],
      ['Players who rode', 'Nearly 300,000'],
      ['Repeat riders', 'More than 6 in 10 riders returned for another trip'],
      ['In-game milestone', 'Ranked #1 hired ride in Lagos Life, ahead of danfo, keke, and okada'],
    ],
    related: { href: '/work/indrive', label: 'See the inDrive case study' },
  },
];

// newest first; stories on the same day keep the order above
export const NEWS = STORIES.map((s, i) => ({ ...s, i })).sort((a, b) => (b.date.localeCompare(a.date)) || a.i - b.i);

export const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayOf = (iso) => String(Number(iso.slice(8, 10)));
export const monthYear = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
export const coverOf = (s) => s.cover || s.pair?.[0];

export const PRESS = {
  boilerplate: 'Vernacular is a brand, marketing and studio agency in Lagos. We find the language communities already trust, make work around it and move it through the people and channels that matter to them.',
  email: 'contact@vernacularltd.com',
};
