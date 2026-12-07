// Sample data for trying the dashboard on the dev server (/team?demo). Never used in production.
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const row = (o) => ({ id: crypto.randomUUID(), status: 'new', tags: [], assigned_to: null, email_sent: true, updated_at: o.created_at, page: '/contact', ...o });

const DATA = [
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

export function demoApi() {
  const rows = DATA.map((r) => ({ ...r }));
  const notes = { [rows[2].id]: [{ id: 'n1', created_at: ago(20), author: 'chris@vernacularltd.com', kind: 'note', body: 'Call booked for Thursday.' }] };
  const me = { user: { email: 'chris@vernacularltd.com', user_metadata: { full_name: 'Chris (demo)' } } };
  const wait = (v) => new Promise((r) => setTimeout(() => r(v), 150));
  const log = (id, body) => (notes[id] ||= []).push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), author: me.user.email, kind: 'event', body });
  return {
    demo: true,
    session: () => wait(me),
    onAuth: () => () => {},
    signIn() {}, signOut() {},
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
  };
}
