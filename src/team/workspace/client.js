// How the workspace talks to the outside: database functions, live updates, files and calls.
// liveClient uses Supabase as the signed-in person. localClient (dev server only, /team?view=workspace&as=someone@vernacularltd.com)
// uses scripts/workspace-local.mjs, so nothing real is touched while trying things out.
import { supabaseUrl, supabaseAnonKey } from '../../config.js';

const BUCKET = 'workspace';
const HOURS = 6;

// signed links are kept until shortly before they run out
function linkCache(sign) {
  const kept = new Map();
  return async (path, download) => {
    const k = path + (download ? `|${download}` : '');
    const had = kept.get(k);
    if (had && had.until > Date.now()) return had.url;
    const url = sign(path, download);
    kept.set(k, { url, until: Date.now() + (HOURS - 1) * 36e5 });
    url.catch(() => kept.delete(k));
    return url;
  };
}

export function liveClient(sb, me) {
  return {
    me,
    async rpc(fn, args) {
      const { data, error } = await sb.rpc(fn, args);
      if (error) {
        // a message written for people comes from our own functions (P0001); anything else is the connection
        const e = new Error(error.code === 'P0001' ? error.message : 'That didn’t go through. Check your connection and try again.');
        e.ours = error.code === 'P0001';
        throw e;
      }
      return data;
    },
    // one private channel; on(event, payload) for each update, state(true/false) as it connects and drops
    channel(topic, on, state = () => {}) {
      let ch = null, gone = false;
      sb.realtime.setAuth().catch(() => {}).then(() => {
        if (gone) return;
        ch = sb.channel(topic, { config: { private: true, broadcast: { self: false } } });
        ch.on('broadcast', { event: '*' }, (m) => on(m.event, m.payload)).subscribe((s) => state(s === 'SUBSCRIBED'));
      });
      return {
        send: (event, payload) => ch?.send({ type: 'broadcast', event, payload }),
        close() { gone = true; if (ch) sb.removeChannel(ch); },
      };
    },
    // sent in pieces, so a dropped connection carries on where it stopped
    async upload(path, file, progress = () => {}) {
      const { Upload } = await import('tus-js-client');
      const { data } = await sb.auth.getSession();
      let job;
      const done = new Promise((ok, no) => {
        job = new Upload(file, {
          endpoint: `${supabaseUrl}/storage/v1/upload/resumable`,
          retryDelays: [0, 2000, 4000, 8000, 15000, 30000],
          headers: { authorization: `Bearer ${data.session?.access_token}`, apikey: supabaseAnonKey },
          uploadDataDuringCreation: true, removeFingerprintOnSuccess: true, chunkSize: 6 * 1024 * 1024,
          metadata: { bucketName: BUCKET, objectName: path, contentType: file.type || 'application/octet-stream', cacheControl: '31536000' },
          onProgress: (a, b) => progress(a / b),
          onError: (e) => no(new Error(/exceed|413|too large/i.test(e.message) ? 'This file is too large to send here. Share it from Google Drive instead.' : 'This file didn’t upload. Check your connection and try again.')),
          onSuccess: () => ok(),
        });
        job.start();
      });
      return { done, stop: () => job.abort(true).catch(() => {}) };
    },
    link: linkCache(async (path, download) => {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, HOURS * 3600, download ? { download } : undefined);
      if (error) throw error;
      return data.signedUrl;
    }),
    remove: (paths) => { sb.storage.from(BUCKET).remove(paths).catch(() => {}); },
    async ice() {
      const { data } = await sb.auth.getSession();
      const r = await fetch('/api/workspace', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: '{"action":"ice"}' });
      if (!r.ok) throw new Error('No call details');
      return (await r.json()).iceServers;
    },
    async preview(url) {
      const { data } = await sb.auth.getSession();
      const r = await fetch('/api/workspace', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ action: 'preview', url }) });
      if (!r.ok) return null;
      return r.json();
    },
    async googleAuthUrl() {
      const { data } = await sb.auth.getSession();
      const r = await fetch('/api/workspace', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ action: 'google_auth_url' }) });
      if (!r.ok) return { configured: false };
      return r.json();
    },
    async gcalSyncEvent(payload) {
      const { data } = await sb.auth.getSession();
      const r = await fetch('/api/workspace', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ action: 'gcal_sync_event', ...payload }) });
      if (!r.ok) return { synced: false };
      return r.json();
    },
    async webhookTest(url, event = 'workspace.test') {
      const { data } = await sb.auth.getSession();
      const r = await fetch('/api/workspace', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ action: 'webhook_test', url, event }) });
      return r.json();
    },
  };
}

export function localClient(me) {
  // a name of its own for each person, so one browser can hold several open connections at once
  const base = `http://${me.split('@')[0]}.localhost:5199`;
  const q = `?as=${encodeURIComponent(me)}`;
  const json = async (url, body) => {
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(body ?? {}) });
    const out = await r.json();
    if (!r.ok) { const e = new Error(out.message); e.ours = true; throw e; }
    return out;
  };
  return {
    me, local: true,
    rpc: (fn, args) => json(`${base}/rpc/${fn}${q}`, args),
    channel(topic, on, state = () => {}) {
      const id = crypto.randomUUID();
      const es = new EventSource(`${base}/events${q}&topic=${encodeURIComponent(topic)}&id=${id}`);
      es.onopen = () => state(true);
      es.onerror = () => state(false);
      es.onmessage = (m) => { const d = JSON.parse(m.data); on(d.event, d.payload); };
      return { send: (event, payload) => json(`${base}/cast${q}`, { topic, id, event, payload }), close: () => es.close() };
    },
    async upload(path, file, progress = () => {}) {
      const x = new XMLHttpRequest();
      const done = new Promise((ok, no) => {
        x.upload.onprogress = (e) => progress(e.loaded / e.total);
        x.onload = () => (x.status === 200 ? ok() : no(new Error('This file didn’t upload.')));
        x.onerror = () => no(new Error('This file didn’t upload.'));
        x.open('PUT', `${base}/file/${encodeURIComponent(path)}${q}`);
        x.send(file);
      });
      return { done, stop: () => x.abort() };
    },
    link: linkCache(async (path) => `${base}/file/${encodeURIComponent(path)}`),
    remove: (paths) => { paths.forEach((p) => fetch(`${base}/file/${encodeURIComponent(p)}${q}`, { method: 'DELETE' })); },
    ice: async () => [],
    preview: (url) => json(`${base}/preview${q}`, { url }).catch(() => null),
    googleAuthUrl: async () => ({ configured: false }),
    gcalSyncEvent: async () => ({ synced: false }),
    webhookTest: async (url) => ({ ok: /^https:\/\//i.test(url || ''), status: /^https:\/\//i.test(url || '') ? 200 : 'Use an https:// URL' }),
  };
}
