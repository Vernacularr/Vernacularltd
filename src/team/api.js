// Everything the team dashboard reads or writes goes through here.
// Real mode talks to Supabase as the signed-in user (the database only lets in @vernacularltd.com
// Google accounts). Demo mode (dev server only, /team?demo) uses sample data in memory.
import { createClient } from '@supabase/supabase-js';
import { supabaseUrl, supabaseAnonKey } from '../config.js';
import { demoApi } from './demo.js';

export const TEAM_DOMAIN = 'vernacularltd.com';
export const isTeamEmail = (e) => !!e && e.toLowerCase().endsWith('@' + TEAM_DOMAIN);

function realApi() {
  if (!supabaseUrl || !supabaseAnonKey) return null;
  const sb = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    async session() { return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s)); return () => data.subscription.unsubscribe(); },
    signIn() {
      const back = window.location.origin + '/team' + window.location.search;
      return sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back, queryParams: { hd: TEAM_DOMAIN, prompt: 'select_account' } } });
    },
    signOut: () => sb.auth.signOut(),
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
  };
}

export function getApi() {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo')) return demoApi();
  return realApi();
}
