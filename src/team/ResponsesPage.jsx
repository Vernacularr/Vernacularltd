// vernacularltd.com/responses: the private page for campaign form answers. It is not part of the team
// area: people get in by typing an email an admin has put on this page's own list. Admins keep that list in Team access (ResponseViewers.jsx).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Toaster, toast } from 'sonner';
import Responses from './Responses.jsx';
import { StepMotif, VernacularIllo } from './BrandArt.jsx';
import { supabaseUrl, supabaseAnonKey } from '../config.js';
import './team.css';
import './responses.css';

function makeApi(onSignedOut) {
  const call = async (action, more = {}) => {
    let r;
    try {
      r = await fetch('/api/responses', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...more }) });
    } catch { throw new Error('No connection. Check your internet and try again.'); }
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) onSignedOut();
    if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
    return d.data;
  };
  return {
    call,
    me: () => call('me'),
    async list() {
      const all = [];
      for (;;) {
        const page = await call('list', { from: all.length });
        all.push(...page);
        if (page.length < 300) return [...new Map(all.map((r) => [r.id, r])).values()];
      }
    },
    decide: (id, decision) => call('decide', { id, decision }),
    notes: (id) => call('notes', { id }),
    addNote: (id, body) => call('addNote', { id, body }),
    // the published form's questions, which anyone can read
    async form(slug) {
      const r = await fetch(`${supabaseUrl}/rest/v1/rpc/form_live`, {
        method: 'POST', headers: { apikey: supabaseAnonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_slug: slug }) });
      return r.ok ? r.json() : null;
    },
  };
}

export default function ResponsesPage() {
  const [me, setMe] = useState(undefined); // undefined while checking, null when signed out
  const [down, setDown] = useState('');
  const api = useMemo(() => makeApi(() => setMe(null)), []);
  const check = useCallback(() => { setDown(''); return api.me().then(setMe).catch((e) => setDown(e.message)); }, [api]);

  useEffect(() => {
    document.title = 'Responses · Vernacular';
    const m = document.createElement('meta');
    m.name = 'robots'; m.content = 'noindex, nofollow';
    document.head.appendChild(m);
    document.body.className = 'tm-body';
    check();
    return () => { m.remove(); document.body.className = ''; };
  }, [check]);

  if (me === null) return <SignIn api={api} onDone={() => { setMe(undefined); check(); }} />;
  if (!me) {
    return (
      <div className="tm rs-gate"><div className="rs-gate-card" role="status">
        <p>{down || 'Opening…'}</p>
        {down && <button type="button" className="tm-btn" onClick={check}>Try again</button>}
      </div></div>
    );
  }
  return <SignedIn api={api} me={me} onSignOut={() => api.call('signOut').then(() => setMe(null)).catch((e) => toast.error(e.message))} />;
}

function SignIn({ api, onDone }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const enter = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await api.call('enter', { email }); onDone(); } catch (e2) { setErr(e2.message); setBusy(false); }
  };
  return (
    <main className="tm rs-gate">
      <div className="rs-gate-card">
        <div className="rs-gate-head">
          <span className="tm-logo light" role="img" aria-label="Vernacular" />
          <span className="rs-gate-art" aria-hidden="true"><StepMotif width={48} dark /><VernacularIllo name="clipboard" size={72} /></span>
        </div>
        <div className="rs-gate-body">
          <h1>Form responses</h1>
          <p>This page is private. Enter the email you were given access with.</p>
          <form className="tm-signin" onSubmit={enter}>
            <label className="fx-field"><span>Email</span><input type="email" required autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            {err && <p className="tm-error" role="alert">{err}</p>}
            <button className="tm-btn tm-btn-dark" type="submit" disabled={busy}>{busy ? 'One moment…' : 'Open responses'}</button>
          </form>
        </div>
      </div>
    </main>
  );
}

function SignedIn({ api, me, onSignOut }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.list().then((r) => { setRows(r); setError(''); }).catch((e) => setError(e.message)), [api]);
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);
  return (
    <div className="tm tm-app">
      <Toaster position="bottom-center" />
      <header className="tm-topbar">
        <div className="tm-topbar-left"><span className="tm-logo light" role="img" aria-label="Vernacular" /></div>
        <div className="tm-topbar-right">
          <span className="rs-me" title={me.email}>{me.email}</span>
          <button type="button" className="tm-signout-btn" onClick={onSignOut}>Sign out</button>
        </div>
      </header>
      <Responses api={api} rows={rows} error={error} onReload={load}
        onChange={(next) => setRows((rs) => rs.map((r) => (r.id === next.id ? next : r)))} />
    </div>
  );
}
