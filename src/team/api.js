// Everything the team dashboard reads or writes goes through here.
// Real mode talks to Supabase as the signed-in user (the database only lets in Google accounts an
// admin has added to the team list). Demo mode (dev server only, /team?demo) uses sample data in memory.
import { createClient } from '@supabase/supabase-js';
import { supabaseUrl, supabaseAnonKey } from '../config.js';
import { demoApi } from './demo.js';
import { liveClient } from './workspace/client.js';


function realApi() {
  if (!supabaseUrl || !supabaseAnonKey) return null;
  const sb = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    async session() { return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s)); return () => data.subscription.unsubscribe(); },
    signIn() {
      // come back to the same view, without any error or code left over from an earlier sign-in
      const q = new URLSearchParams(window.location.search);
      ['error', 'error_code', 'error_description', 'code', 'state'].forEach((k) => q.delete(k));
      const back = window.location.origin + '/team' + (q.toString() ? `?${q}` : '');
      return sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back, queryParams: { prompt: 'select_account' } } });
    },
    // email and password: only emails an admin has added can create an account (the database refuses the rest),
    // and the account only works once the link in the confirmation email is clicked
    async passwordSignIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw new Error(/confirm/i.test(error.message) ? 'Confirm your email first: click the link we sent you, then sign in.'
        : /invalid/i.test(error.message) ? "That email and password don't match. Check them, or set a new password." : error.message);
    },
    async signUp(email, password) {
      const { data, error } = await sb.auth.signUp({ email: email.trim().toLowerCase(), password, options: { emailRedirectTo: `${window.location.origin}/team` } });
      if (error) throw new Error(/database error|not been given access/i.test(error.message) ? "That email hasn't been given access. Ask an admin to add it under Team access first."
        : /password/i.test(error.message) ? error.message.replace(/^Password/, 'The password') : error.message);
      return { confirm: !data.session }; // true: they need to click the link in their email
    },
    async sendPasswordLink(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${window.location.origin}/team?reset=1` });
      if (error) throw new Error(error.message);
    },
    async setPassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw new Error(error.message);
    },
    signOut: () => sb.auth.signOut(),
    workspace: (email) => liveClient(sb, email.toLowerCase()),
    async list() {
      // newest first, in pages of 1000 so nothing is ever cut off
      const all = [];
      for (let from = 0; ; from += 1000) {
        const page = must(await sb.from('enquiries').select('*').order('created_at', { ascending: false }).range(from, from + 999));
        all.push(...page);
        if (page.length < 1000) return all;
      }
    },
    async update(id, patch) { return must(await sb.from('enquiries').update(patch).eq('id', id).select().single()); },
    async remove(id) { must(await sb.from('enquiries').delete().eq('id', id)); },
    async notes(id) { return must(await sb.from('enquiry_notes').select('*').eq('enquiry_id', id).order('created_at')); },
    async addNote(id, body, author) { return must(await sb.from('enquiry_notes').insert({ enquiry_id: id, body, author }).select().single()); },
    async removeNote(noteId) { must(await sb.from('enquiry_notes').delete().eq('id', noteId)); },
    async members() { return must(await sb.rpc('team_members')); },
    async lineManagers() { return must(await sb.rpc('line_managers')); },
    // is this person on the team list, and are they an admin
    async myTeam() {
      const { data } = await sb.auth.getSession();
      const email = data.session?.user?.email?.toLowerCase();
      const t = must(await sb.from('team_access').select('*').eq('email', email).maybeSingle());
      return { member: !!t, admin: !!t?.is_admin, enquiries: !!t?.can_enquiries,
        insights: { write: !!(t?.can_write_insights || t?.can_approve_insights), approve: !!t?.can_approve_insights },
        links: !!(t?.can_edit_links || t?.is_admin), workspace: !!t?.can_workspace };
    },
    team: {
      async list() { return must(await sb.from('team_access').select('*').order('added_at')); },
      async add(email, isAdmin = false) { return must(await sb.from('team_access').insert({ email: email.trim().toLowerCase(), is_admin: isAdmin }).select().single()); },
      async update(email, patch) { return must(await sb.from('team_access').update(patch).eq('email', email).select().single()); },
      async remove(email) { must(await sb.from('team_access').delete().eq('email', email)); },
    },

    // who can open the private page /responses (admins only)
    responseViewers: {
      async list() { return must(await sb.rpc('response_people')); },
      async add(email, campaign) { must(await sb.rpc('response_person_add', { p_email: email, p_campaign: campaign })); },
      async remove(email, campaign) { must(await sb.rpc('response_person_remove', { p_email: email, p_campaign: campaign })); },
    },

    // ── finance ──
    // what this person can do in Finance: { request, ask, manager, approve, pay, invoice }, all false if they aren't listed
    async myAccess() {
      const { data } = await sb.auth.getSession();
      const email = data.session?.user?.email?.toLowerCase();
      const [a, t] = await Promise.all([
        sb.from('finance_access').select('*').eq('email', email).maybeSingle().then(must),
        sb.from('team_access').select('is_line_manager').eq('email', email).maybeSingle().then(must),
      ]);
      const ask = !!(a?.can_request || a?.can_approve || a?.can_pay);
      const manager = !!t?.is_line_manager;
      // request: sees Payment requests (to ask, or to approve as a line manager); ask: can make one
      return { request: ask || manager, ask, manager, approve: !!a?.can_approve, pay: !!a?.can_pay, invoice: !!a?.can_invoice };
    },
    async notify(event, id) {
      // emails finance about a new request, or the requester about a decision (api/notify.js)
      // keepalive lets it finish if the page is closed; tried 3 times so a dropped connection doesn't lose it
      for (let attempt = 1; ; attempt++) {
        const { data } = await sb.auth.getSession();
        try {
          const r = await fetch('/api/notify', {
            method: 'POST', keepalive: true,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
            body: JSON.stringify({ event, id }),
          });
          if (r.ok) return;
          if (r.status < 500 || attempt >= 3) throw new Error('Email not sent');
        } catch (e) {
          if (attempt >= 3) throw e;
        }
        await new Promise((ok) => setTimeout(ok, attempt * 1500));
      }
    },
    requests: {
      async list() { return must(await sb.from('money_requests').select('*').order('created_at', { ascending: false }).limit(2000)); },
      async create(row) { return must(await sb.from('money_requests').insert(row).select().single()); },
      async update(id, patch) { return must(await sb.from('money_requests').update(patch).eq('id', id).select().single()); },
      async notes(id) { return must(await sb.from('request_notes').select('*').eq('request_id', id).order('created_at')); },
      async addNote(id, body, author) { return must(await sb.from('request_notes').insert({ request_id: id, body, author }).select().single()); },
      async removeNote(noteId) { must(await sb.from('request_notes').delete().eq('id', noteId)); },
      async files(id) {
        const files = must(await sb.from('request_files').select('*').eq('request_id', id).order('created_at'));
        if (!files.length) return files;
        const { data } = await sb.storage.from('finance').createSignedUrls(files.map((f) => f.path), 3600);
        return files.map((f) => ({ ...f, url: data?.find((d) => d.path === f.path)?.signedUrl || '' }));
      },
      async upload(id, file, kind = 'evidence') {
        const safe = file.name.replace(/[^\w.\-]+/g, '-').slice(-80) || 'file';
        const path = `${id}/${crypto.randomUUID()}-${safe}`;
        must(await sb.storage.from('finance').upload(path, file, { contentType: file.type || undefined, upsert: false }));
        return must(await sb.from('request_files').insert({ request_id: id, kind, path, name: file.name, size: file.size, mime: file.type || null, uploaded_by: '' }).select().single());
      },
    },
    // bank accounts someone saved for their own requests; the database only ever returns their own
    savedAccounts: {
      async list() { return must(await sb.from('saved_accounts').select('id,bank_name,account_name,account_number').order('account_name')); },
      async save(a) { return must(await sb.from('saved_accounts').upsert({ bank_name: a.bank_name, account_name: a.account_name, account_number: a.account_number }, { onConflict: 'owner,bank_name,account_number' }).select().single()); },
      async remove(id) { must(await sb.from('saved_accounts').delete().eq('id', id)); },
    },
    access: {
      async list() { return must(await sb.from('finance_access').select('*').order('added_at')); },
      async add(email, rights = { can_request: true }) { return must(await sb.from('finance_access').insert({ email: email.trim().toLowerCase(), ...rights }).select().single()); },
      async update(email, patch) { return must(await sb.from('finance_access').update(patch).eq('email', email).select().single()); },
      async remove(email) { must(await sb.from('finance_access').delete().eq('email', email)); },
    },
    invoices: {
      async list() { return must(await sb.from('invoices').select('id,number,status,client_name,project,issued_on,due_on,currency,total,created_by,updated_at').order('created_at', { ascending: false }).limit(2000)); },
      async get(id) { return must(await sb.from('invoices').select('*').eq('id', id).single()); },
      async create(row) { return must(await sb.from('invoices').insert(row).select().single()); },
      async update(id, patch) { return must(await sb.from('invoices').update(patch).eq('id', id).select().single()); },
      async remove(id) { must(await sb.from('invoices').delete().eq('id', id)); },
      async logDownload(id) { must(await sb.rpc('log_invoice_download', { p_id: id })); },
    },
    // the links page (vernacularltd.com/links): one row, doc is being edited, live is on the site
    links: {
      async get() { return must(await sb.from('link_page').select('*').eq('id', 1).single()); },
      async save(doc) { return must(await sb.from('link_page').update({ doc }).eq('id', 1).select().single()); },
      async publish(doc) { return must(await sb.from('link_page').update({ doc, live: doc }).eq('id', 1).select().single()); },
      // views, visitors, clicks and the breakdowns for the last `days` days (null: all time)
      async stats(days) { return must(await sb.rpc('link_stats', { p_days: days })); },
    },
    // campaign forms (vernacularltd.com/<slug>): doc is being edited, live is on the site
    forms: {
      async list() { return must(await sb.from('form_pages').select('id,slug,doc,live,published_at,published_by,updated_at,updated_by').order('created_at', { ascending: false })); },
      async get(id) { return must(await sb.from('form_pages').select('*').eq('id', id).single()); },
      async create(row) { return must(await sb.from('form_pages').insert(row).select().single()); },
      async save(id, patch) { return must(await sb.from('form_pages').update(patch).eq('id', id).select().single()); },
      async publish(id, patch) { return must(await sb.from('form_pages').update(patch).eq('id', id).select().single()); },
      async remove(id) { must(await sb.from('form_pages').delete().eq('id', id)); },
    },
    insights: {
      async list() { return must(await sb.from('articles').select('id,slug,status,doc,live,published_at,preview_token,review_note,submitted_by,reviewed_by,created_by,updated_by,updated_at').order('updated_at', { ascending: false })); },
      async get(id) { return must(await sb.from('articles').select('*').eq('id', id).single()); },
      async create(row) { return must(await sb.from('articles').insert(row).select().single()); },
      async update(id, patch) { return must(await sb.from('articles').update(patch).eq('id', id).select().single()); },
      async remove(id) { must(await sb.from('articles').delete().eq('id', id)); },
      async events(id) { return must(await sb.from('article_events').select('*').eq('article_id', id).order('at')); },
      async slugTaken(slug, id) { return (must(await sb.from('articles').select('id').eq('slug', slug).neq('id', id))).length > 0; },
      // a picture for an article: stored publicly, returns its address
      async upload(blob, name) {
        const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}-${name}`;
        must(await sb.storage.from('insights').upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false, cacheControl: '31536000' }));
        return sb.storage.from('insights').getPublicUrl(path).data.publicUrl;
      },
      // emails and publishing (api/insights.js)
      async act(action, id) {
        const { data } = await sb.auth.getSession();
        const r = await fetch('/api/insights', {
          method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
          body: JSON.stringify({ action, id }),
        });
        const out = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(out.error || 'That didn\'t work. Try again in a minute.');
        return out;
      },
    },
    audit: {
      // newest first; pass the last id you have to get older entries
      async list(before, limit = 300) {
        let q = sb.from('audit_log').select('*').order('id', { ascending: false }).limit(limit);
        if (before) q = q.lt('id', before);
        return must(await q);
      },
    },
  };
}

export function getApi() {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo')) return demoApi();
  return realApi();
}
