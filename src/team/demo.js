import { THIRTEENTH_MONTH } from '../forms/seed.js';
import seed from '../../supabase/insights-seed.json';
import newsSeed from '../../supabase/news-seed.json';
// Sample data for trying the dashboard on the dev server (/team?demo). Never used in production.
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const row = (o) => ({ id: crypto.randomUUID(), status: 'new', tags: [], assigned_to: null, email_sent: true, updated_at: o.created_at, page: '/contact', ...o });

const DATA = [
  row({ created_at: ago(1), kind: 'creator', name: 'Ifeoma Nwosu', email: 'ifeoma.creates@gmail.com', phone: '0907 222 3344', handle: 'instagram.com/ifeomacreates', platform: 'Instagram, TikTok', followers: '32,000', content_type: 'Lifestyle', page: '/13th-month',
    fields: [{ label: 'Campaign', value: '13th Month challenge' }, { label: 'Your Name', value: 'Ifeoma Nwosu' }, { label: 'Email Address', value: 'ifeoma.creates@gmail.com' }, { label: 'Phone or WhatsApp Number', value: '0907 222 3344' }, { label: 'Main Social Media Profile Link', value: 'instagram.com/ifeomacreates' }, { label: 'Which Platforms Do You Actively Create On?', value: 'Instagram, TikTok' }, { label: 'What Kind of Content Do You Create?', value: 'Lifestyle' }, { label: 'Approximate Follower Count', value: '32,000' }, { label: 'Are You Available To Take Part If Selected?', value: "Yes, I'm available" }] }),
  row({ created_at: ago(2), kind: 'brand', name: 'Ada Obi', email: 'ada@acmefoods.ng', phone: '0803 123 4567', company: 'Acme Foods', role: 'Head of Marketing', heard_from: 'Search',
    fields: [{ label: 'Company or Brand Name', value: 'Acme Foods' }, { label: 'Your Name', value: 'Ada Obi' }, { label: 'Your Role', value: 'Head of Marketing' }, { label: 'Work Email', value: 'ada@acmefoods.ng' }, { label: 'Phone/ WhatsApp Number', value: '0803 123 4567' }, { label: 'What Are You Trying to Achieve?', value: 'Launching a new snack line in Lagos and Abuja in Q1. We want creators who feel real, not ads.' }, { label: 'How Did You Hear About Us?', value: 'Search' }] }),
  row({ created_at: ago(5), kind: 'creator', name: 'Tunde Adeyemi', phone: '0812 555 0101', handle: '@tundecomedy', platform: 'TikTok', followers: '50k – 100k', location: 'Lagos', content_type: 'Comedy skits', other_handles: 'IG @tunde.skits', page: '/for-creators',
    fields: [{ label: 'Your Name', value: 'Tunde Adeyemi' }, { label: 'Email Address/ WhatsApp Number', value: '0812 555 0101' }, { label: 'Main Social Media Handle', value: '@tundecomedy' }, { label: 'Main Platform', value: 'TikTok' }, { label: 'Approximate Follower Count', value: '50k – 100k' }, { label: 'What Kind of Content Do You Create?', value: 'Comedy skits' }, { label: 'Where Are You Based?', value: 'Lagos' }] }),
  row({ created_at: ago(26), kind: 'agency', status: 'in_progress', assigned_to: 'chris@vernacularltd.com', name: 'Kemi Bello', email: 'kemi@northstar.agency', company: 'Northstar', role: 'Account Director',
    fields: [{ label: 'Company or Brand Name', value: 'Northstar' }, { label: 'Your Name', value: 'Kemi Bello' }, { label: 'Work Email', value: 'kemi@northstar.agency' }, { label: 'What Does Your Client Need?', value: 'A creator-led campaign for a fintech client, 6 weeks.' }] }),
  row({ created_at: ago(50), kind: 'creator', status: 'replied', tags: ['beauty', 'shortlist'], name: 'Zainab Musa', email: 'zainab@gmail.com', handle: '@zaibeauty', platform: 'Instagram', followers: '10k – 50k', location: 'Abuja', content_type: 'Beauty and lifestyle', page: '/for-creators',
    fields: [{ label: 'Your Name', value: 'Zainab Musa' }, { label: 'Email Address/ WhatsApp Number', value: 'zainab@gmail.com' }, { label: 'Main Social Media Handle', value: '@zaibeauty' }, { label: 'Main Platform', value: 'Instagram' }] }),
  row({ created_at: ago(120), kind: 'note', status: 'closed', name: 'Femi', email: 'femi@yahoo.com', fields: [{ label: 'Your Name', value: 'Femi' }, { label: 'Work Email', value: 'femi@yahoo.com' }, { label: 'Your Message', value: 'Loved the Google work. Are you hiring designers?' }] }),
  row({ created_at: ago(300), kind: 'brand', status: 'won', tags: ['retainer'], assigned_to: 'chris@vernacularltd.com', name: 'Ifeoma Nwosu', email: 'ifeoma@glowco.com', company: 'GlowCo', fields: [{ label: 'Company or Brand Name', value: 'GlowCo' }, { label: 'Your Name', value: 'Ifeoma Nwosu' }] }),
];

// more made-up 13th Month answers, for the Responses page: hours ago, name, profile, platforms, content, followers, availability, tags
const MONTH13 = [
  [3, 'Bola Ade', 'https://www.tiktok.com/@bola.cooks', 'TikTok, YouTube', 'Food and beverage', '120k', 0, ['shortlisted']],
  [7, 'Chidera Eze', '@chideraeze', 'Instagram', 'Fashion and beauty', '18,500 followers', 0, []],
  [21, 'Musa Danjuma', 'youtube.com/@musatravels', 'YouTube, Facebook, Other: Threads', 'Travel', '640,000', 1, ['maybe']],
  [30, 'Seyi Coker', 'instagram.com/seyicoker', 'Instagram, X / Twitter', 'Comedy', 'IG 45k, X 12k', 0, []],
  [31, 'Amaka Obi', 'https://instagram.com/amaka.fit', 'Instagram, TikTok', 'Fitness and wellness', '9,200', 0, ['not a fit']],
  [54, 'Bola Ade', 'https://www.tiktok.com/@bola.cooks', 'TikTok', 'Food and beverage', '118k', 0, []],
  [76, 'Halima Yusuf', 'instagram.com/halimastyles', 'Instagram, TikTok, YouTube', 'Fashion and beauty', '1.1M', 1, ['shortlisted']],
  [120, 'Kunle Bright', 'x.com/kunlebright', 'X / Twitter', 'Business and education', 'growing fast', 0, []],
  [170, 'Ngozi Ike', 'tiktok.com/@ngozidances', 'TikTok', 'Music and entertainment', '72,300', 0, []],
].map(([h, name, handle, platform, content, followers, later, tags]) => {
  const email = `${name.toLowerCase().replace(/ /g, '.')}@example.com`;
  const answers = [name, email, '0803 555 0100', handle, platform, content, followers,
    'I have wanted to do something for the people who work through December and never get a bonus. My audience asks me about money every single week, and this feels like a story they would tell with me.',
    'A week of short videos where I hand a 13th month to people on my street: the bread seller, the bus conductor, my old teacher. Each one ends with them choosing who gets the next.',
    later ? "I'd like to discuss the timing" : "Yes, I'm available", 'Yes'];
  return row({ created_at: ago(h), kind: 'creator', tags, name, email, phone: '0803 555 0100', handle, platform, followers, content_type: content, page: '/13th-month',
    fields: [{ label: 'Campaign', value: '13th Month challenge' }, ...THIRTEENTH_MONTH.questions.map((q, i) => ({ label: q.label, value: answers[i] }))] });
});

export function demoApi() {
  const worst = new URLSearchParams(window.location.search).has('worst');
  const rows = [
    ...(worst ? [
      row({ created_at: ago(0.1), kind: 'brand', name: 'Aleksandra Wiśniewska-Kowalczyk', email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com', company: 'Northwind-Industries-Holdings-International-Ltd', tags: ['customer-feedback-from-enterprise-onboarding', 'q1-2027'], fields: [{ label: 'What Are You Trying to Achieve?', value: 'Pan-African creator rollout across 14 cities with strict brand compliance and bilingual deliverables.' }] }),
      row({ created_at: ago(0.3), kind: 'creator', name: 'Đặng Thị Ngọc Hân', email: 'a@b.test', handle: '@thisisaverylongusernamethatisallowed', platform: 'TikTok', followers: '1,284,000', location: 'Lagos', fields: [{ label: 'Message', value: '<b>Literal HTML</b> &amp; **markdown** test.' }] }),
      row({ created_at: ago(-24), kind: 'note', name: 'J', email: '', company: '', fields: [{ label: 'Message', value: 'One-letter name with missing email and future timestamp.' }] }),
    ] : []),
    ...[...DATA, ...MONTH13].map((r) => ({ ...r })).sort((x, y) => (x.created_at < y.created_at ? 1 : -1)),
  ];
  const notes = { [rows.find((r) => r.kind === 'brand').id]: [{ id: 'n1', created_at: ago(20), author: 'chris@vernacularltd.com', kind: 'note', body: 'Call booked for Thursday.' }] };
  const me = { user: { email: worst ? 'bartholomew.fitzgerald@northwind-industries-holdings.example.com' : 'chris@vernacularltd.com', user_metadata: { full_name: worst ? 'Christopher Alexander Montgomery III' : 'Chris (demo)' } } };
  const wait = (v) => new Promise((r) => setTimeout(() => r(v), 150));
  const log = (id, body) => (notes[id] ||= []).push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), author: me.user.email, kind: 'event', body });
  return {
    demo: true,
    // &signedout shows the sign-in screen
    session: () => wait(new URLSearchParams(window.location.search).has('signedout') ? null : me),
    onAuth: () => () => {},
    signIn() {}, signOut() {},
    passwordSignIn: () => wait(), signUp: () => wait({ confirm: true }), sendPasswordLink: () => wait(), setPassword: () => wait(),
    list: () => wait(rows.map((r) => ({ ...r }))),
    async update(id, patch) {
      const r = rows.find((x) => x.id === id);
      if (patch.status && patch.status !== r.status) log(id, `Status: ${r.status.replace('_', ' ')} → ${patch.status.replace('_', ' ')}`);
      if ('assigned_to' in patch && patch.assigned_to !== r.assigned_to) log(id, patch.assigned_to ? `Assigned to ${patch.assigned_to}` : 'Unassigned');
      Object.assign(r, patch, { updated_at: new Date().toISOString() });
      return wait({ ...r });
    },
    async remove(id) { rows.splice(rows.findIndex((x) => x.id === id), 1); return wait(); },
    notes: (id) => wait([...(notes[id] || [])]),
    async addNote(id, body) { const n = { id: crypto.randomUUID(), created_at: new Date().toISOString(), author: me.user.email, kind: 'note', body }; (notes[id] ||= []).push(n); return wait(n); },
    async removeNote(nid) { for (const k in notes) notes[k] = notes[k].filter((n) => n.id !== nid); return wait(); },
    members: () => wait([{ email: 'chris@vernacularltd.com', name: 'Chris' }, { email: 'tolu@vernacularltd.com', name: 'Tolu' }]),
    savedAccounts: (() => {
      const saved = [{ id: 'sa1', bank_name: 'GTBank', account_name: 'Tunde Adeyemi', account_number: '0123456789' }, { id: 'sa2', bank_name: 'Zenith Bank', account_name: 'Prop Hire Lagos Ltd', account_number: '1012345678' }];
      return {
        list: () => wait(saved.map((a) => ({ ...a })).sort((a, b) => a.account_name.localeCompare(b.account_name))),
        async save(a) {
          const had = saved.find((x) => x.bank_name === a.bank_name && x.account_number === a.account_number);
          if (had) { Object.assign(had, a); return wait({ ...had }); }
          const n = { id: crypto.randomUUID(), bank_name: a.bank_name, account_name: a.account_name, account_number: a.account_number }; saved.push(n); return wait({ ...n });
        },
        async remove(id) { saved.splice(saved.findIndex((x) => x.id === id), 1); return wait(); },
      };
    })(),
    lineManagers: () => wait([{ email: 'chris@vernacularltd.com', name: 'Chris' }, { email: 'ada@vernacularltd.com', name: 'Ada' }]),
    // try other access levels with /team?demo&as=approver (approves only), &as=finance (pays only),
    // &as=manager (a line manager who asks), &as=staff (asks only, picks a line manager),
    // &as=none (no Finance), &as=invoices; no &as= has every right
    myAccess: () => wait(DEMO_ACCESS[new URLSearchParams(window.location.search).get('as')] || DEMO_ACCESS.all),
    notify: () => wait(),
    // admins (no &as=, or &as=all) see Team access
    // &as=writer writes Insights only; &as=mary approves them
    myTeam: () => {
      const as = new URLSearchParams(window.location.search).get('as');
      return wait({ member: true, admin: ['all', null].includes(as), enquiries: !['finance', 'writer', 'mary'].includes(as),
        insights: { write: ['all', null, 'writer', 'mary'].includes(as), approve: ['all', null, 'mary'].includes(as) },
        links: ['all', null, 'links'].includes(as), workspace: demoWorkspace().includes(me.user.email) });
    },
    insights: insightsDemo(wait),
    links: linksDemo(me.user.email, wait),
    forms: formsDemo(me.user.email, wait),
    team: teamDemo(wait),
    requests: financeDemo(me.user.email, wait),
    access: accessDemo(wait),
    audit: auditDemo(wait),
    invoices: invoicesDemo(me.user.email, wait),
  };
}

// ── finance sample data ──
const day = (d) => new Date(Date.now() + d * 86400e3).toISOString().slice(0, 10);
function financeDemo(me, wait) {
  let ref = 14;
  const req = (o) => ({ id: crypto.randomUUID(), ref: ref++, status: 'pending', currency: 'NGN', project: null, line_manager: 'chris@vernacularltd.com', manager_at: ago(1), manager_note: null, needed_by: null, reviewed_by: null, reviewed_at: null, review_note: null, paid_by: null, paid_at: null, payment_ref: null, updated_at: o.created_at, ...o });
  const rows = [
    req({ created_at: ago(0.2), status: 'manager', manager_at: null, type: 'payment', payee_type: 'influencer', payee_name: '3 creators, Acme launch', amount: 450000, purpose: 'First half of the fee for three creators.', project: 'Acme Foods launch', requested_by: 'tolu@vernacularltd.com',
      bank_name: 'GTBank', account_name: 'Tunde Adeyemi', account_number: '0123456789',
      accounts: [{ bank_name: 'GTBank', account_name: 'Tunde Adeyemi', account_number: '0123456789', amount: '200000.00' }, { bank_name: 'Kuda', account_name: 'Zainab Musa', account_number: '2009876543', amount: '150000.00' }, { bank_name: 'Opay', account_name: 'Femi Ade', account_number: '8031234567', amount: '100000.00' }] }),
    req({ created_at: ago(0.5), status: 'manager', manager_at: null, type: 'payment', payee_type: 'vendor', payee_name: 'Prop Hire Lagos', amount: 95000, purpose: 'Furniture and props for the GlowCo shoot.', project: 'GlowCo retainer', needed_by: day(2), bank_name: 'Zenith Bank', account_name: 'Prop Hire Lagos Ltd', account_number: '1012345678', requested_by: 'tolu@vernacularltd.com' }),
    req({ created_at: ago(1), type: 'payment', payee_type: 'influencer', payee_name: 'Tunde Adeyemi', amount: 350000, purpose: '2 TikTok skits for the Acme Foods snack launch, first half of the fee.', project: 'Acme Foods launch', needed_by: day(3), bank_name: 'GTBank', account_name: 'Tunde Adeyemi', account_number: '0123456789', requested_by: 'tolu@vernacularltd.com' }),
    req({ created_at: ago(4), type: 'refund', payee_type: 'staff', payee_name: 'Tolu Bakare', amount: 18500, purpose: 'Uber to and from the GlowCo shoot in Lekki.', project: 'GlowCo retainer', bank_name: 'Kuda', account_name: 'Tolu Bakare', account_number: '2001234567', requested_by: 'tolu@vernacularltd.com' }),
    req({ created_at: ago(28), type: 'payment', payee_type: 'vendor', payee_name: 'Lens & Light Studio', amount: 420000, purpose: 'Studio hire and lighting, 1 day.', project: 'GlowCo retainer', needed_by: day(-1), bank_name: 'Access Bank', account_name: 'Lens and Light Studio Ltd', account_number: '0698765432', requested_by: 'tolu@vernacularltd.com', status: 'approved', reviewed_by: me, reviewed_at: ago(20) }),
    req({ created_at: ago(30), type: 'refund', payee_type: 'staff', payee_name: 'Chris Oladejo', amount: 45000, purpose: 'Props for the Acme Foods content day.', project: 'Acme Foods launch', bank_name: 'Providus Bank', account_name: 'Christopher Oladejo', account_number: '1300000000', requested_by: me, line_manager: null, manager_at: null }),
    req({ created_at: ago(96), type: 'payment', payee_type: 'influencer', payee_name: 'Zainab Musa', amount: 600, currency: 'USD', purpose: 'Instagram Reel + 3 stories.', bank_name: 'Grey (USD)', account_name: 'Zainab Musa', account_number: '8812345678', requested_by: 'tolu@vernacularltd.com', status: 'paid', reviewed_by: me, reviewed_at: ago(90), paid_by: me, paid_at: ago(80), payment_ref: 'TRF-88213' }),
    req({ created_at: ago(140), type: 'payment', payee_type: 'other', payee_name: 'Canva Pro', amount: 25000, purpose: 'Annual subscription', requested_by: 'tolu@vernacularltd.com', status: 'rejected', reviewed_by: me, reviewed_at: ago(130), review_note: 'We already have a team plan. Ask Chris for a seat.', bank_name: '', account_name: '', account_number: '' }),
    req({ created_at: ago(50), type: 'payment', payee_type: 'vendor', payee_name: 'Sound Hire Co', amount: 120000, purpose: 'Mics and a sound engineer for the Acme podcast.', project: 'Acme Foods launch', bank_name: 'UBA', account_name: 'Sound Hire Co', account_number: '1023456789', requested_by: me, line_manager: 'mary@vernacularltd.com', manager_at: null, status: 'rejected', reviewed_by: 'mary@vernacularltd.com', reviewed_at: ago(45), review_note: 'Can we get a second quote first?' }),
  ];
  const notes = {};
  const files = {};
  const svg = (label, bg) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="${bg}"/><text x="40" y="90" font-family="Arial" font-size="40" fill="#1b1b1a">${label}</text></svg>`)}`;
  files[rows[0].id] = [{ id: 'f1', kind: 'evidence', name: 'tunde-invoice.pdf', mime: 'application/pdf', size: 182000, url: svg('Invoice (PDF)', '#fff'), created_at: ago(1), uploaded_by: 'tolu@vernacularltd.com' }];
  files[rows[1].id] = [{ id: 'f2', kind: 'evidence', name: 'uber-receipt.jpg', mime: 'image/jpeg', size: 90000, url: svg('Uber receipt', '#f1f1f1'), created_at: ago(4), uploaded_by: 'tolu@vernacularltd.com' },
    { id: 'f3', kind: 'evidence', name: 'uber-return.jpg', mime: 'image/jpeg', size: 88000, url: svg('Return trip', '#eef6ee'), created_at: ago(4), uploaded_by: 'tolu@vernacularltd.com' }];
  const log = (id, body) => (notes[id] ||= []).push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), author: me, kind: 'event', body });
  return {
    list: () => {
      const as = new URLSearchParams(window.location.search).get('as');
      return wait(rows.filter((r) => !as || ['all', 'approver', 'finance'].includes(as) || r.requested_by === me || (as === 'manager' && r.line_manager === me)).map((r) => ({ ...r })));
    },
    async create(o) {
      const a = DEMO_ACCESS[new URLSearchParams(window.location.search).get('as')] || DEMO_ACCESS.all;
      if (!a.manager && !o.line_manager) throw new Error('Choose your line manager. They approve it before it goes to finance.');
      const r = req({ ...o, created_at: new Date().toISOString(), requested_by: me, payee_type: o.type === 'refund' ? 'staff' : o.payee_type,
        ...(a.manager ? { status: 'pending', line_manager: null, manager_at: null } : { status: 'manager', manager_at: null }) });
      rows.unshift(r);
      return wait({ ...r });
    },
    async update(id, patch) {
      const r = rows.find((x) => x.id === id);
      const now = new Date().toISOString();
      if (patch.status && patch.status !== r.status && r.status === 'rejected') {
        const back = r.line_manager && !r.manager_at ? 'manager' : 'pending';
        if (r.requested_by !== me) throw new Error('Only the person who asked can ask for another review');
        if (patch.status !== back) throw new Error('It goes back to whoever rejected it');
        if (!(notes[id] || []).some((n) => n.kind === 'note' && n.author === me && n.created_at > r.reviewed_at)) throw new Error('Add a note answering the reason it was rejected first');
        log(id, `Asked ${r.reviewed_by} to review it again`);
        Object.assign(r, { status: back, reopened_from: r.reviewed_by, reopened_at: now, reviewed_by: null, reviewed_at: null, review_note: null, updated_at: now });
        return wait({ ...r });
      }
      if (patch.status && patch.status !== r.status) {
        const a = DEMO_ACCESS[new URLSearchParams(window.location.search).get('as')] || DEMO_ACCESS.all;
        if (r.status === 'manager' && patch.status !== 'cancelled') {
          if (r.line_manager !== me) throw new Error(`Only ${r.line_manager} (the line manager) can approve this one`);
          if (patch.status === 'rejected' && !patch.review_note?.trim()) throw new Error('Give a reason when rejecting a request');
          if (patch.status === 'pending') Object.assign(r, { manager_at: now });
          else Object.assign(r, { reviewed_by: me, reviewed_at: now });
          log(id, patch.status === 'pending' ? `Line manager approved${patch.manager_note ? ': ' + patch.manager_note : ''}. Sent to finance.` : 'Line manager rejected: ' + patch.review_note);
          Object.assign(r, patch, { updated_at: now });
          return wait({ ...r });
        }
        if (['approved', 'rejected'].includes(patch.status) && !a.approve) throw new Error('Only an approver can approve or reject requests');
        if (patch.status === 'paid' && !a.pay) throw new Error('Only finance can mark a request as paid');
        if (patch.status === 'paid' && r.status !== 'approved') throw new Error('It has to be approved before finance can pay it');
        if (['approved', 'rejected'].includes(patch.status) && r.requested_by === me) throw new Error('Someone else has to approve your own request');
        if (patch.status === 'rejected' && !patch.review_note?.trim()) throw new Error('Give a reason when rejecting a request');
        if (patch.status === 'declined') {
          if (!a.pay) throw new Error('Only finance can decline to pay a request');
          if (r.status !== 'approved') throw new Error('Only an approved request that has not been paid can be declined');
          if (!patch.decline_note?.trim()) throw new Error('Give a reason for not paying it');
          Object.assign(r, { declined_by: me, declined_at: now });
        }
        if (['approved', 'rejected'].includes(patch.status)) Object.assign(r, { reviewed_by: me, reviewed_at: now });
        if (patch.status === 'paid') {
          if (!(files[id] || []).some((f) => f.kind === 'proof')) throw new Error('Attach the payment receipt before marking it paid');
          Object.assign(r, { paid_by: me, paid_at: now });
        }
        log(id, { approved: 'Approved' + (patch.review_note ? ': ' + patch.review_note : ''), rejected: 'Rejected: ' + patch.review_note, paid: 'Marked as paid' + (patch.payment_ref ? ` (ref ${patch.payment_ref})` : ''), declined: 'Finance declined to pay it: ' + patch.decline_note, cancelled: 'Cancelled by the requester' }[patch.status]);
      }
      Object.assign(r, patch, { updated_at: now });
      return wait({ ...r });
    },
    notes: (id) => wait([...(notes[id] || [])]),
    async addNote(id, body) { const n = { id: crypto.randomUUID(), created_at: new Date().toISOString(), author: me, kind: 'note', body }; (notes[id] ||= []).push(n); return wait(n); },
    async removeNote(nid) { for (const k in notes) notes[k] = notes[k].filter((n) => n.id !== nid); return wait(); },
    files: (id) => wait([...(files[id] || [])]),
    async upload(id, file, kind = 'evidence') {
      const f = { id: crypto.randomUUID(), kind, name: file.name, mime: file.type, size: file.size, url: URL.createObjectURL(file), created_at: new Date().toISOString(), uploaded_by: me };
      (files[id] ||= []).push(f);
      return wait(f);
    },
  };
}

const DEMO_ACCESS = {
  all: { request: true, ask: true, manager: true, approve: true, pay: true, invoice: true },
  approver: { request: true, ask: true, approve: true, pay: false, invoice: false },
  finance: { request: true, ask: true, approve: false, pay: true, invoice: true },
  manager: { request: true, ask: true, manager: true, approve: false, pay: false, invoice: false },
  staff: { request: true, ask: true, approve: false, invoice: false },
  invoices: { request: false, approve: false, invoice: true },
  none: { request: false, approve: false, invoice: false },
};
function accessDemo(wait) {
  const row = (email, r, a, i, p = false) => ({ email, can_request: r, can_approve: a, can_invoice: i, can_pay: p, added_by: 'setup', added_at: ago(500) });
  const list = [row('chris@vernacularltd.com', true, true, false), row('tolu@vernacularltd.com', true, false, false), row('ada@vernacularltd.com', true, false, true, true)];
  const lastApprover = (email) => !list.some((a) => a.can_approve && a.email !== email);
  const lastPayer = (email) => !list.some((a) => a.can_pay && a.email !== email);
  const NO_PAYER = 'Give someone else the Pay right first. There must always be one person who pays.';
  return {
    list: () => wait(list.map((a) => ({ ...a }))),
    async add(email, rights = { can_request: true }) { const a = { ...row(email.toLowerCase(), false, false, false), ...rights }; list.push(a); return wait({ ...a }); },
    async update(email, patch) {
      const a = list.find((x) => x.email === email);
      if (a.can_approve && patch.can_approve === false && lastApprover(email)) throw new Error('Give someone else approval rights first. There must always be one approver.');
      if (a.can_pay && patch.can_pay === false && lastPayer(email)) throw new Error(NO_PAYER);
      Object.assign(a, patch); return wait({ ...a });
    },
    async remove(email) {
      const a = list.find((x) => x.email === email);
      if (a.can_approve && lastApprover(email)) throw new Error('Give someone else approval rights first. There must always be one approver.');
      if (a.can_pay && lastPayer(email)) throw new Error(NO_PAYER);
      list.splice(list.indexOf(a), 1); return wait();
    },
  };
}

function invoicesDemo(me, wait) {
  let n = 3;
  const inv = (o) => ({ id: crypto.randomUUID(), currency: 'NGN', created_by: me, updated_at: ago(5), ...o });
  const rows = [
    inv({ number: 'VN-2026-003', status: 'draft', client_name: 'Acme Foods', project: 'Snack launch', issued_on: day(0), due_on: day(14), total: 0, data: { cname: 'Acme Foods', project: 'Snack launch', rows: [{ t: 'Creator campaign', s: '6 creators, 12 TikToks', q: 1, r: '', a: '2400000' }] } }),
    inv({ number: 'VN-2026-002', status: 'sent', client_name: 'GlowCo', project: 'November retainer', issued_on: day(-40), due_on: day(-10), total: 1687500, data: { cname: 'GlowCo', project: 'November retainer', rows: [{ t: 'Monthly retainer', s: 'Strategy, creator management, reporting', q: 1, r: '', a: '1500000' }] } }),
    inv({ number: 'VN-2026-001', status: 'paid', client_name: 'Northstar', project: 'Fintech pilot', issued_on: day(-70), due_on: day(-56), total: 903000, data: { cname: 'Northstar', rows: [{ t: 'Pilot campaign', s: '', q: 1, r: '', a: '800000' }] } }),
  ];
  return {
    list: () => wait(rows.map(({ data, ...r }) => ({ ...r }))),
    get: (id) => wait(structuredClone(rows.find((r) => r.id === id))),
    async create(o) { const r = inv({ ...o, number: o.number || `VN-2026-${String(++n).padStart(3, '0')}`, updated_at: new Date().toISOString() }); rows.unshift(r); return wait(structuredClone(r)); },
    async update(id, patch) { const r = rows.find((x) => x.id === id); Object.assign(r, structuredClone(patch), { updated_at: new Date().toISOString() }); return wait(structuredClone(r)); },
    async remove(id) { rows.splice(rows.findIndex((x) => x.id === id), 1); return wait(); },
    logDownload: () => wait(),
  };
}

function auditDemo(wait) {
  let id = 40;
  const worst = new URLSearchParams(window.location.search).has('worst');
  const e = (h, actor, area, action, subject, summary) => ({ id: id--, at: ago(h), actor, area, action, subject_id: null, subject, summary });
  const T = 'tolu@vernacularltd.com', C = 'chris@vernacularltd.com';
  const list = [
    ...(worst ? [
      e(0.05, '🦊fox@example.test', 'request', 'requested', 'R-0999 · Northwind-Industries-Holdings-International-Ltd', 'Requested ₦123,456,789.90 with Q3 Board Deck — FINAL (revised) v12 [approved by legal].pdf'),
    ] : []),
    e(0.2, C, 'invoice', 'invoice_downloaded', 'VN-2026-003 · Acme Foods', 'Downloaded the PDF (₦2,709,000.00)'),
    e(0.5, C, 'invoice', 'invoice_edited', 'VN-2026-003 · Acme Foods', 'Edited the invoice (total ₦0.00 → ₦2,709,000.00)'),
    e(1, T, 'request', 'requested', 'R-0014 · Tunde Adeyemi', 'Asked for ₦350,000.00 (influencer payment): 2 TikTok skits for the Acme Foods snack launch, first half of the fee.'),
    e(1, T, 'request', 'file_added', 'R-0014 · Tunde Adeyemi', 'Added evidence: tunde-invoice.pdf'),
    e(2, 'website', 'enquiry', 'enquiry_received', 'Ada Obi · Acme Foods', 'New brand enquiry from the website'),
    e(4, T, 'request', 'requested', 'R-0015 · Tolu Bakare', 'Asked for ₦18,500.00 (refund): Uber to and from the GlowCo shoot in Lekki.'),
    e(20, C, 'request', 'approved', 'R-0016 · Lens & Light Studio', 'Approved ₦420,000.00'),
    e(21, C, 'access', 'access_changed', 'tolu@vernacularltd.com', 'Changed Finance access from nothing to Request payment'),
    e(26, C, 'enquiry', 'enquiry_assigned', 'Kemi Bello · Northstar', 'Assigned to chris@vernacularltd.com'),
    e(28, T, 'request', 'edited', 'R-0016 · Lens & Light Studio', 'Changed the bank details'),
    e(80, C, 'request', 'paid', 'R-0018 · Zainab Musa', 'Marked $600.00 as paid (ref TRF-88213)'),
    e(130, C, 'request', 'rejected', 'R-0019 · Canva Pro', 'Rejected ₦25,000.00: We already have a team plan. Ask Chris for a seat.'),
    e(200, C, 'invoice', 'invoice_paid', 'VN-2026-001 · Northstar', 'Marked as Paid (₦860,000.00)'),
    e(300, C, 'enquiry', 'enquiry_deleted', 'Spam Bot', 'Deleted the enquiry and its notes'),
  ];
  return { list: (before) => wait(list.filter((x) => !before || x.id < before)) };
}

// who is ticked "Workspace" in the demo: nobody, until you tick them (kept for this tab)
const demoWorkspace = () => JSON.parse(sessionStorage.getItem('demo-workspace') || '[]');
function teamDemo(wait) {
  const worst = new URLSearchParams(window.location.search).has('worst');
  const row = (email, admin) => ({ email, is_admin: admin, is_line_manager: admin, can_enquiries: true, can_workspace: demoWorkspace().includes(email), added_by: 'setup', added_at: ago(500) });
  const list = [
    row('chris@vernacularltd.com', true),
    ...(worst ? [
      row('bartholomew.fitzgerald@northwind-industries-holdings.example.com', false),
      row('abdulazeezhikmatomolade@gmail.com', false),
      row('j@b.test', false),
    ] : []),
    row('tolu@vernacularltd.com', false),
    row('ada@vernacularltd.com', false),
  ];
  const lastAdmin = (email) => !list.some((a) => a.is_admin && a.email !== email);
  const NO_ADMIN = 'Make someone else an admin first. There must always be one admin.';
  return {
    list: () => wait(list.map((a) => ({ ...a }))),
    async add(email, admin = false) { const a = { ...row(email.toLowerCase(), admin), added_by: 'chris@vernacularltd.com', added_at: new Date().toISOString() }; list.push(a); return wait({ ...a }); },
    async update(email, patch) {
      const a = list.find((x) => x.email === email);
      if (a.is_admin && patch.is_admin === false && lastAdmin(email)) throw new Error(NO_ADMIN);
      Object.assign(a, patch);
      sessionStorage.setItem('demo-workspace', JSON.stringify(list.filter((x) => x.can_workspace).map((x) => x.email)));
      return wait({ ...a });
    },
    async remove(email) {
      const a = list.find((x) => x.email === email);
      if (a.is_admin && lastAdmin(email)) throw new Error(NO_ADMIN);
      list.splice(list.indexOf(a), 1); return wait();
    },
  };
}

// ── Articles and news sample data: the three live articles and two live stories, one draft waiting for review ──
function insightsDemo(wait) {
  const now = () => new Date().toISOString();
  const rows = [...newsSeed, ...seed].map((a, i) => ({ id: crypto.randomUUID(), slug: a.slug, status: 'approved', doc: a.doc, live: a.doc, published_at: `${a.doc.date}T09:00:00Z`,
    preview_token: crypto.randomUUID(), review_note: null, submitted_by: 'samuel@vernacularltd.com', reviewed_by: 'mary@vernacularltd.com', created_by: 'samuel@vernacularltd.com', updated_by: 'samuel@vernacularltd.com', updated_at: ago(30 + i) }));
  rows.unshift({ id: crypto.randomUUID(), slug: 'why-creators-should-own-their-audience', status: 'review', live: null, published_at: null, preview_token: crypto.randomUUID(), review_note: null,
    submitted_by: 'samuel@vernacularltd.com', reviewed_by: null, created_by: 'samuel@vernacularltd.com', updated_by: 'samuel@vernacularltd.com', updated_at: ago(3),
    doc: { headline: 'Why creators should own their audience', description: 'Platforms change the rules overnight. Here is how creators keep their community when they do.', audience: 'creators', kind: 'Creator playbook',
      question: 'What happens to my audience if the app changes?', answer: 'You lose reach overnight unless your regulars can find you somewhere you control.', author: { name: 'Samuel Obiora', role: 'Copywriter' },
      cover: { mode: 'build', spec: { comp: 'object', illo: 'ringlight' }, alt: 'A ring light inside a purple oval' },
      blocks: [{ id: 'd1', type: 'p', text: 'Every creator has a story about the week the algorithm changed.' }, { id: 'd2', type: 'h2', text: 'Rent the reach, own the relationship' }, { id: 'd3', type: 'p', text: 'Treat each platform as a **discovery channel**, not a home.' }] } });
  const events = {};
  const ev = (id, action, note) => (events[id] ||= []).push({ id: Math.random(), at: now(), actor: 'chris@vernacularltd.com', action, note });
  const find = (id) => rows.find((r) => r.id === id);
  return {
    list: () => wait(rows.map((r) => ({ ...r }))),
    get: (id) => wait({ ...find(id) }),
    async create(row) { const r = { id: crypto.randomUUID(), status: 'draft', live: null, published_at: null, preview_token: crypto.randomUUID(), review_note: null, created_by: 'chris@vernacularltd.com', updated_at: now(), ...row }; rows.unshift(r); return wait({ ...r }); },
    async update(id, patch) {
      const r = find(id);
      if (patch.status && patch.status !== r.status) ev(id, patch.status, patch.review_note);
      if ((patch.doc || patch.slug) && r.status === 'approved' && !patch.status) patch = { ...patch, status: 'draft' };
      Object.assign(r, patch, { updated_at: now(), updated_by: 'chris@vernacularltd.com' });
      return wait({ ...r });
    },
    async remove(id) { rows.splice(rows.findIndex((r) => r.id === id), 1); return wait(); },
    events: (id) => wait([...(events[id] || [])]),
    slugTaken: (slug, id) => wait(rows.some((r) => r.slug === slug && r.id !== id)),
    upload: (blob) => wait(URL.createObjectURL(blob)),
    async act(action, id) {
      const r = find(id);
      if (action === 'publish') { r.live = { ...r.doc, date: r.doc.date || new Date().toISOString().slice(0, 10) }; r.doc = r.live; r.published_at ||= now(); ev(id, 'published'); }
      if (action === 'unpublish') { r.live = null; ev(id, 'unpublished'); }
      return wait({ ok: true, rebuilt: true, article: { ...r } });
    },
  };
}

// ── campaign forms sample data: the 13th Month form ──
function formsDemo(me, wait) {
  const at = new Date(Date.now() - 2 * 86400e3).toISOString();
  const rows = [{ id: 'f-13th', slug: '13th-month', doc: structuredClone(THIRTEENTH_MONTH), live: structuredClone(THIRTEENTH_MONTH),
    published_at: at, published_by: 'chris@vernacularltd.com', created_at: at, updated_at: at, updated_by: 'chris@vernacularltd.com' }];
  const find = (id) => { const r = rows.find((x) => x.id === id); if (!r) throw new Error('Not found (PGRST116)'); return r; };
  const now = () => new Date().toISOString();
  return {
    list: () => wait(structuredClone(rows)),
    get: (id) => wait(structuredClone(find(id))),
    live: (slug) => wait(structuredClone(rows.find((r) => r.slug === slug)?.live || null)),
    async create({ slug, doc }) {
      if (rows.some((r) => r.slug === slug)) throw new Error('duplicate key value (23505)');
      const r = { id: `f-${Math.random().toString(36).slice(2, 8)}`, slug, doc: structuredClone(doc), live: null, published_at: null, published_by: null, created_at: now(), updated_at: now(), updated_by: me };
      rows.unshift(r); return wait(structuredClone(r));
    },
    async save(id, patch) {
      const r = find(id);
      if (patch.slug && patch.slug !== r.slug) {
        if (r.published_at) throw new Error("This form has been published, so its address can't change.");
        if (rows.some((x) => x.slug === patch.slug)) throw new Error('duplicate key value (23505)');
      }
      Object.assign(r, structuredClone(patch), { updated_at: now(), updated_by: me });
      if ('live' in patch) { r.published_at = now(); r.published_by = me; }
      return wait(structuredClone(r));
    },
    publish(id, patch) { return this.save(id, patch); },
    async remove(id) { rows.splice(rows.indexOf(find(id)), 1); return wait(null); },
  };
}

// ── links page sample data: what was on Linktree ──
function linksDemo(me, wait) {
  const doc = {
    bio: "Brand, marketing and studio production. We don't market at people. We market through communities.",
    socials: [
      { kind: 'instagram', url: 'https://www.instagram.com/vernacularco/' },
      { kind: 'tiktok', url: 'https://www.tiktok.com/@vernacularco' },
      { kind: 'website', url: 'https://www.vernacularltd.com/' },
      { kind: 'x', url: 'https://x.com/vernacularco' },
      { kind: 'linkedin', url: 'https://www.linkedin.com/company/vernacularltd/' },
    ],
    items: [
      { id: 's1', type: 'link', title: 'Claim your 13th Month', note: '', url: 'https://www.vernacularltd.com/13th-month', hidden: false, featured: true },
      { id: 's2', type: 'heading', title: 'Work with Vernacular' },
      { id: 's3', type: 'link', title: 'Looking for an execution partner?', note: "Let's talk", url: 'https://www.vernacularltd.com/for-agencies', hidden: false, featured: false },
      { id: 's4', type: 'link', title: 'Looking for a creative partner to help your brand connect with people?', note: 'Explore brand solutions', url: 'https://www.vernacularltd.com/for-brands', hidden: false, featured: false },
      { id: 's5', type: 'link', title: 'Got influence, creativity or a community?', note: 'Join our creator network', url: 'https://www.vernacularltd.com/for-creators', hidden: false, featured: false },
      { id: 's6', type: 'link', title: 'Explore our website', note: '', url: 'https://www.vernacularltd.com/', hidden: false, featured: false },
    ],
  };
  const row = { id: 1, doc, live: structuredClone(doc), published_at: new Date(Date.now() - 3 * 86400e3).toISOString(), published_by: 'chris@vernacularltd.com', updated_at: new Date(Date.now() - 3 * 86400e3).toISOString(), updated_by: 'chris@vernacularltd.com' };
  const copy = () => structuredClone(row);
  // made-up visits for the last 120 days, so the Stats tab has something to show
  const ev = [];
  const links = doc.items.filter((x) => x.type === 'link');
  const pick = (pairs) => { let r = Math.random() * pairs.reduce((a, p) => a + p[1], 0); for (const [v, w] of pairs) { if ((r -= w) < 0) return v; } return pairs[0][0]; };
  for (let d = 119; d >= 0; d--) {
    const views = Math.round(18 + 14 * Math.sin(d / 9) + Math.random() * 16 + (d < 10 ? 25 : 0));
    for (let i = 0; i < views; i++) {
      const at = new Date(Date.now() - d * 86400e3 - Math.random() * 80000e3).toISOString();
      const base = { at, source: pick([['Instagram', 52], ['TikTok', 27], ['X', 7], ['Direct', 9], ['LinkedIn', 5]]), country: pick([['NG', 78], ['GH', 6], ['GB', 7], ['US', 5], ['KE', 4]]), device: pick([['Phone', 88], ['Desktop', 9], ['Tablet', 3]]), visitor: `${d}-${Math.floor(Math.random() * views * 0.8)}` };
      ev.push({ ...base, kind: 'view' });
      if (Math.random() < 0.46) { const l = pick(links.map((x, j) => [x, j === 0 ? 5 : 6 - j])); ev.push({ ...base, kind: 'click', item_id: l.id, item_title: l.title, url: l.url }); }
    }
  }
  const stats = (days) => {
    const since = days ? Date.now() - days * 86400e3 : 0;
    const e = ev.filter((x) => Date.parse(x.at) >= since);
    const v = e.filter((x) => x.kind === 'view'), c = e.filter((x) => x.kind === 'click');
    const count = (list, key) => Object.entries(list.reduce((m, x) => ((m[x[key]] = (m[x[key]] || 0) + 1), m), {})).map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);
    const dayOf = (x) => new Date(Date.parse(x.at) + 3600e3).toISOString().slice(0, 10);
    const dm = {};
    e.forEach((x) => { const k = dayOf(x); (dm[k] ||= { day: k, views: 0, clicks: 0 })[x.kind === 'view' ? 'views' : 'clicks']++; });
    const lm = {};
    c.forEach((x) => { (lm[x.item_id] ||= { id: x.item_id, title: x.item_title, url: x.url, clicks: 0 }).clicks++; });
    return { views: v.length, visitors: new Set(v.map((x) => x.visitor)).size, clicks: c.length, first: ev[0].at,
      days: Object.values(dm).sort((a, b) => a.day.localeCompare(b.day)), links: Object.values(lm).sort((a, b) => b.clicks - a.clicks),
      sources: count(v, 'source'), countries: count(v, 'country'), devices: count(v, 'device') };
  };
  return {
    stats: (days) => wait(stats(days)),
    get: () => wait(copy()),
    async save(d) { row.doc = structuredClone(d); row.updated_at = new Date().toISOString(); row.updated_by = me; return wait(copy()); },
    async publish(d) { row.doc = structuredClone(d); row.live = structuredClone(d); row.published_at = row.updated_at = new Date().toISOString(); row.published_by = row.updated_by = me; return wait(copy()); },
  };
}
