// Vernacular team dashboard (/team): every enquiry sent through the website, with status,
// owner, tags, notes, creator details for campaign shortlists, and CSV export.
import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { getApi } from './api.js';
import { fmtDate, ago, who, badgeCount, csvSafe, waLink } from './shared.js';
import { campaignOf } from './responses.js';
import { FilterPopover, SearchIcon } from './Filters.jsx';
import { ChromeEmblem, EmptyState, HoldButton, SignInShowcase, SlidingTabs, useSlideIndicator } from './BrandArt.jsx';
import Requests, { waitingOn } from './Requests.jsx';
import Invoices from './Invoices.jsx';
import Activity from './Activity.jsx';
import TeamAccess from './TeamAccess.jsx';
import Insights from './Insights.jsx';
import LinksArea from './LinksArea.jsx';
import Responses from './Responses.jsx';
import './team.css';

const loadWorkspace = () => import('./workspace/Workspace.jsx').catch((err) => {
  try {
    if (!sessionStorage.getItem('v-chunk-reload')) {
      sessionStorage.setItem('v-chunk-reload', '1');
      window.location.reload();
      return new Promise(() => {});
    }
  } catch { /* ignore */ }
  throw err;
});
const Workspace = lazy(loadWorkspace);
const inWorkspace = () => new URLSearchParams(window.location.search).get('view') === 'workspace';

class WorkspaceBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(err) { console.error('Workspace load error:', err); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="tm tm-loader" role="alert">
        <div className="tm-loader-inner">
          <svg className="tm-step-mark" width="60" height="48" viewBox="0 0 60 48" aria-hidden="true">
            <rect x="0" y="36" width="10" height="12" fill="#F2EEE3" />
            <rect x="10" y="24" width="12" height="12" fill="#F2EEE3" />
            <rect x="22" y="12" width="24" height="12" fill="#F2EEE3" />
            <rect x="46" y="0" width="14" height="12" fill="#F75115" />
          </svg>
          <span className="tm-logo" role="img" aria-label="Vernacular" />
          <p className="tm-loader-label">The workspace didn’t finish loading.</p>
          <div className="tm-loader-acts">
            <button type="button" className="tm-btn tm-btn-dark" onClick={() => window.location.reload()}>Reload workspace</button>
            {this.props.onDashboard && <button type="button" className="tm-btn" onClick={() => { this.setState({ error: null }); this.props.onDashboard(); }}>Back to dashboard</button>}
          </div>
        </div>
      </div>
    );
  }
}

const VIEWS = ['enquiries', 'responses', 'insights', 'links', 'requests', 'invoices', 'activity', 'people'];

const KINDS = [
  ['all', 'All enquiries'],
  ['brand', 'Brands'],
  ['agency', 'Agencies'],
  ['creator', 'Creators'],
  ['note', 'Notes'],
];
const KIND_ONE = { brand: 'Brand', agency: 'Agency', creator: 'Creator', note: 'Note' };
const STATUSES = [
  ['new', 'New'],
  ['in_progress', 'In progress'],
  ['replied', 'Replied'],
  ['won', 'Won'],
  ['closed', 'Closed'],
  ['spam', 'Spam'],
];
const STATUS_NAME = Object.fromEntries(STATUSES);
const OPEN = ['new', 'in_progress', 'replied'];
const STATUS_FILTERS = [['open', 'Open'], ...STATUSES, ['any', 'Any status']];

const CSV_COLUMNS = [
  ['created_at', 'Received'], ['kind', 'Type'], ['status', 'Status'], ['name', 'Name'], ['email', 'Email'], ['phone', 'Phone / WhatsApp'],
  ['company', 'Company'], ['role', 'Role'], ['handle', 'Main handle'], ['other_handles', 'Other handles'], ['platform', 'Platform'],
  ['followers', 'Followers'], ['location', 'Based in'], ['content_type', 'Content'], ['heard_from', 'Heard about us'],
  ['assigned_to', 'Owner'], ['tags', 'Tags'], ['campaign', 'Form'], ['page', 'Sent from'],
];

// campaign forms (Links > Forms) send a "Campaign" row first; everything else came from the website's own forms
const answer = (r, re) => r.fields?.find((f) => re.test(f.label))?.value;
const summary = (r) => answer(r, /achieve|help with|client need|message|subject/i) || r.content_type || '';
const subjectFor = (r) => `${KIND_ONE[r.kind]} enquiry from ${r.name || 'the website'}`;

function toCsv(rows) {
  const cell = (v) => {
    const s = csvSafe(Array.isArray(v) ? v.join(', ') : v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = [...CSV_COLUMNS.map(([, h]) => h), 'All answers'];
  const lines = rows.map((r) => [
    ...CSV_COLUMNS.map(([k]) => (k === 'created_at' ? fmtDate(r[k]) : k === 'status' ? STATUS_NAME[r[k]] : k === 'kind' ? KIND_ONE[r[k]] : k === 'campaign' ? campaignOf(r) || 'Website' : r[k])),
    (r.fields || []).map((f) => `${f.label.trim()}: ${f.value}`).join(' | '),
  ].map(cell).join(','));
  return '﻿' + [head.map(cell).join(','), ...lines].join('\r\n');
}
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// dev server only: the workspace as a sample person (scripts/workspace-local.mjs)
const Local = import.meta.env.DEV && lazy(async () => {
  const [{ default: W }, { localClient }] = await Promise.all([import('./workspace/Workspace.jsx'), import('./workspace/client.js')]);
  const client = localClient(new URLSearchParams(window.location.search).get('as'));
  return { default: () => <W client={client} onDashboard={() => window.location.assign('/team?demo')} /> };
});

export default function Team() {
  if (import.meta.env.DEV && inWorkspace() && new URLSearchParams(window.location.search).get('as')) return <Suspense><Local /></Suspense>;
  return <SignedIn />;
}

function SignedIn() {
  const api = useMemo(getApi, []);
  const [session, setSession] = useState(undefined); // undefined = still checking
  const [team, setTeam] = useState(undefined); // { member, admin } once checked
  // Google sign-in for someone not on the team list is refused by the database and comes back with an error
  const [refused] = useState(() => {
    const was = /error_description=/.test(window.location.search + window.location.hash);
    if (was) {
      // show the message once, then clear the error from the address so the next sign-in starts clean
      const u = new URL(window.location.href);
      ['error', 'error_code', 'error_description'].forEach((k) => u.searchParams.delete(k));
      u.hash = '';
      window.history.replaceState(null, '', u);
    }
    return was;
  });

  // arriving from a "set your password" email: ask for the new password before anything else
  const [resetting, setResetting] = useState(() => {
    const u = new URL(window.location.href);
    if (!u.searchParams.has('reset')) return false;
    u.searchParams.delete('reset');
    window.history.replaceState(null, '', u);
    return true;
  });

  useEffect(() => {
    document.title = 'Team · Vernacular';
    let m = document.querySelector('meta[name="robots"]');
    if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m); }
    m.content = 'noindex, nofollow';
    document.body.className = 'tm-body';
    return () => { m.remove(); document.body.className = ''; };
  }, []);

  const [ws, setWs] = useState(inWorkspace); // the workspace, or the dashboard
  useEffect(() => { const f = () => setWs(inWorkspace()); window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, []);
  const toWorkspace = () => { window.history.pushState(null, '', '/team?view=workspace'); setWs(true); };
  const toDashboard = () => { window.history.pushState(null, '', '/team'); setWs(false); };
  const email = session?.user?.email;
  const client = useMemo(() => (email && api?.workspace ? api.workspace(email) : null), [api, email]);

  useEffect(() => {
    if (!api) return undefined;
    api.session().then(setSession);
    return api.onAuth(setSession);
  }, [api]);
  useEffect(() => {
    if (!api || !session) { setTeam(undefined); return; }
    api.myTeam().then(setTeam).catch(() => setTeam({ member: false, admin: false }));
  }, [api, session?.user?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  const previewLoader = import.meta.env.DEV && new URLSearchParams(window.location.search).has('loader');
  if (previewLoader) return <TeamLoader label="Checking team access…" />;
  if (!api) return <Gate title="Not connected yet" text="The team database hasn't been set up for this site yet." />;
  if (session === undefined) return <TeamLoader label="Checking session…" />;
  if (!session) return <SignIn api={api} refused={refused} />;
  if (resetting) return <NewPassword api={api} email={session.user.email} onDone={() => setResetting(false)} />;
  if (team === undefined) return <TeamLoader label="Loading your workspace…" />;
  if (!team.member) {
    return (
      <Gate title="This account isn't on the team" text={`You're signed in as ${session.user.email}. Ask an admin to add this email under Team access, or sign in with the account you were given access with.`}>
        <button className="tm-btn tm-btn-dark" type="button" onClick={() => api.signOut()}>Sign out</button>
      </Gate>
    );
  }
  if (ws && client && !team.workspace) {
    return <WorkspaceRequestGate client={client} onDashboard={toDashboard} />;
  }
  if (ws && client) return <WorkspaceBoundary onDashboard={toDashboard}><Suspense fallback={<TeamLoader label="Opening the workspace…" />}><Workspace client={client} onDashboard={toDashboard} onSignOut={() => api.signOut()} /></Suspense></WorkspaceBoundary>;
  return <Dashboard onWorkspace={!team.workspace ? null : client ? toWorkspace : import.meta.env.DEV && api.demo ? () => window.location.assign('/team?view=workspace&as=chris@vernacularltd.com') : null} api={api} me={session.user} admin={team.admin} canEnquiries={team.enquiries} insights={team.insights || {}} links={!!team.links} onTeamChanged={() => api.myTeam().then(setTeam).catch(() => {})} />;
}

function WorkspaceRequestGate({ client, onDashboard }) {
  const [req, setReq] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    client.rpc('ws_access_my_status').then((list) => {
      const hit = (list || []).find((r) => r.type === 'workspace' && r.status === 'pending');
      if (hit) setReq(hit);
    }).catch(() => {});
  }, [client]);
  const ask = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const out = await client.rpc('ws_access_request', { p_type: 'workspace', p_key: 'workspace', p_note: note.trim() });
      setReq(out);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  return (
    <Gate
      title={req ? 'Workspace access requested' : 'Request access to Vernacular Workspace'}
      text={req
        ? 'Your request has been sent to Vernacular admins. As soon as they approve it, you’ll be able to enter Vernacular HQ, Office, Projects, Playbook & Docs, and Team Chat.'
        : 'Vernacular Workspace is our shared home for Office desks, active client Projects, Playbook & Docs, Meeting Notes, and Team Chat. Request access below and an admin will unlock your seat.'}
    >
      {err && <p className="tm-error" role="alert" style={{ marginBottom: 10 }}>{err}</p>}
      {!req ? (
        <form onSubmit={ask} style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
          <input
            type="text"
            className="tm-input"
            maxLength={300}
            placeholder="Optional note for the admin (e.g. your team or role)…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{ width: '100%', height: 38, padding: '0 12px', border: '1px solid #CFCBC0', borderRadius: 4, font: 'inherit' }}
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="tm-btn tm-btn-dark" type="submit" disabled={busy}>{busy ? 'Sending request…' : 'Request workspace access'}</button>
            <button className="tm-btn" type="button" onClick={onDashboard}>Back to dashboard</button>
          </div>
        </form>
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="tm-btn tm-btn-dark" type="button" onClick={() => window.location.reload()}>Check access again</button>
          <button className="tm-btn" type="button" onClick={onDashboard}>Back to dashboard</button>
        </div>
      )}
    </Gate>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#FFFFFF" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#FFFFFF" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.33A9 9 0 0 0 9 18Z" opacity=".92" />
      <path fill="#FFFFFF" d="M3.97 10.71A5.41 5.41 0 0 1 3.69 9c0-.6.1-1.17.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.04l3.01-2.33Z" opacity=".82" />
      <path fill="#FFFFFF" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" opacity=".95" />
    </svg>
  );
}

// Sign in with Google, or with an email and password. Only emails an admin has added can get in either way.
function SignIn({ api, refused }) {
  const readMode = () => {
    const m = new URLSearchParams(window.location.search).get('mode');
    return m === 'signup' || m === 'forgot' ? m : 'signin';
  };
  const [mode, setMode] = useState(readMode); // signin | signup | forgot
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(''); // a message once an email has been sent
  const go = (m) => {
    setMode(m); setErr(''); setDone(''); setShowPw(false);
    const u = new URL(window.location.href);
    if (m === 'signin') u.searchParams.delete('mode'); else u.searchParams.set('mode', m);
    window.history.pushState(null, '', u);
  };
  useEffect(() => {
    const onPop = () => { setMode(readMode()); setErr(''); setDone(''); setShowPw(false); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      if (mode === 'signin') await api.passwordSignIn(email, password);
      else if (mode === 'signup') {
        const { confirm } = await api.signUp(email, password);
        if (confirm) setDone(`We sent a link to ${email.trim()}. Click it to confirm your email, then sign in here.`);
      } else {
        await api.sendPasswordLink(email);
        setDone(`If ${email.trim()} has been given access, we sent it a link to set a new password.`);
      }
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };

  const titles = { signin: 'Team sign-in', signup: 'Create your password', forgot: 'Set a new password' };
  const texts = {
    signin: refused ? "That Google account hasn't been given access. Ask an admin to add it under Team access, then try again." : 'For the Vernacular team. Use the email you were given access with.',
    signup: 'Use the email an admin gave access to. We will email you a link to confirm it.',
    forgot: "Forgot it, or only used Google so far? We'll email you a link to set one.",
  };

  return (
    <Gate mode={mode} title={done ? 'Check your email' : titles[mode]} text={done || texts[mode]}>
      {mode === 'signin' && (
        <>
          <button className="tm-btn tm-btn-dark" type="button" onClick={() => api.signIn()}>
            <GoogleMark /><span>Continue with Google</span>
          </button>
          <div className="tm-or"><span>or use your email</span></div>
        </>
      )}
      {!done && (
        <form className="tm-signin" onSubmit={submit}>
          <label className="fx-field"><span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="name@vernacularltd.com" /></label>
          {mode !== 'forgot' && (
            <label className="fx-field"><span>Password{mode === 'signup' ? ' (at least 8 characters)' : ''}</span>
              <div className="tm-pw-wrap">
                <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'signup' ? 8 : undefined}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
                <button type="button" className="tm-pw-toggle" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
                  {showPw ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>
          )}
          {err && <p className="tm-error" role="alert">{err}</p>}
          <button className={`tm-btn${mode === 'signin' ? '' : ' tm-btn-dark'}`} type="submit" disabled={busy}>
            {busy ? 'One moment…' : { signin: 'Sign in with email', signup: 'Create account', forgot: 'Email me a link' }[mode]}</button>
        </form>
      )}
      <p className="tm-signin-links">
        {mode !== 'signin' && <button type="button" className="tm-link" onClick={() => go('signin')}>Back to sign in</button>}
        {mode === 'signin' && <button type="button" className="tm-link" onClick={() => go('signup')}>New here? Create a password</button>}
        {mode === 'signin' && <button type="button" className="tm-link" onClick={() => go('forgot')}>Forgot password?</button>}
      </p>
    </Gate>
  );
}

function NewPassword({ api, email, onDone }) {
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await api.setPassword(password); onDone(); } catch (e2) { setErr(e2.message); setBusy(false); }
  };
  return (
    <Gate title="Set a new password" text={`For ${email}. From now on you can sign in with this email and password.`}>
      <form className="tm-signin" onSubmit={submit}>
        <label className="fx-field"><span>New password (at least 8 characters)</span>
          <div className="tm-pw-wrap">
            <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
            <button type="button" className="tm-pw-toggle" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
              {showPw ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>
        {err && <p className="tm-error" role="alert">{err}</p>}
        <button className="tm-btn tm-btn-dark" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
      <p className="tm-signin-links"><button type="button" className="tm-link" onClick={onDone}>Skip for now</button></p>
    </Gate>
  );
}

function TeamLoader({ label = 'Loading…' }) {
  return (
    <div className="tm tm-loader" role="status" aria-live="polite">
      <div className="tm-loader-inner">
        {/* Official 4-piece Vernacular step motif (Studio Dark unified loader across Team & Workspace) */}
        <svg className="tm-step-mark" width="60" height="48" viewBox="0 0 60 48" aria-hidden="true">
          <rect className="tm-step s1" x="0" y="36" width="10" height="12" fill="#F2EEE3" />
          <rect className="tm-step s2" x="10" y="24" width="12" height="12" fill="#F2EEE3" />
          <rect className="tm-step s3" x="22" y="12" width="24" height="12" fill="#F2EEE3" />
          <rect className="tm-step s4" x="46" y="0" width="14" height="12" fill="#F75115" />
        </svg>
        <span className="tm-logo" role="img" aria-label="Vernacular" />
        <p className="tm-loader-label">{label}</p>
      </div>
    </div>
  );
}

function Gate({ title, text, mode = 'signin', children }) {
  return (
    <div className="tm tm-gate">
      <SignInShowcase mode={mode} />
      <div className="tm-gate-side">
        <div className="tm-gate-card">
          <div className="tm-gate-top">
            <a href="/" className="tm-logo light" aria-label="Vernacular — back to vernacularltd.com" />
            <span className="tm-gate-tag">Team studio</span>
          </div>
          <div className="tm-gate-body" key={title}>
            <h1>{title}</h1>
            {text && <p>{text}</p>}
            {children}
          </div>
        </div>
        <a href="/" className="tm-gate-back">← Back to vernacularltd.com</a>
      </div>
    </div>
  );
}

function Dashboard({ onWorkspace, api, me, admin, canEnquiries, insights, links, onTeamChanged }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('all');
  const [status, setStatus] = useState('open');
  const [owner, setOwner] = useState('anyone');
  const [q, setQ] = useState('');
  const [source, setSource] = useState('any'); // any | site | a campaign name
  const [view, setView] = useState(() => { const v = new URLSearchParams(window.location.search).get('view'); return VIEWS.includes(v) ? v : 'enquiries'; });
  const [openId, setOpenId] = useState(() => (view === 'enquiries' ? new URLSearchParams(window.location.search).get('id') : null));
  const [members, setMembers] = useState([]);
  // enquiries this person has opened, kept in this browser: opened ones drop out of the nav counts
  const seenKey = `tm-seen:${me.email}`;
  const [seen, setSeen] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem(seenKey) || '[]')); } catch { return new Set(); } });
  const markSeen = (id) => {
    if (!id || seen.has(id)) return;
    const next = new Set(seen).add(id);
    setSeen(next);
    try { localStorage.setItem(seenKey, JSON.stringify([...next].slice(-2000))); } catch { /* storage full or blocked */ }
  };
  useEffect(() => { markSeen(openId); }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  const unread = (r) => r.status === 'new' && !seen.has(r.id);
  const [navOpen, setNavOpen] = useState(false);
  const [access, setAccess] = useState(null); // null while checking
  const [reqCount, setReqCount] = useState(0);
  const navRef = useRef(null);
  const finance = !!(access?.approve || access?.pay); // approvers and payers see every request

  // Finance is only shown to people given access. Approvers and payers see every request; others see their own.
  const loadAccess = () => api.myAccess().then((a) => {
    setAccess(a);
    if (a.request) api.requests.list().then((rs) => setReqCount(waitingOn(rs, a, me.email))).catch(() => {});
  }).catch(() => setAccess({ request: false, approve: false, pay: false, invoice: false }));
  useEffect(() => { loadAccess(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // what this person can open; a link to something they can't use lands on the first thing they can
  const allowed = { enquiries: !!canEnquiries, responses: !!canEnquiries, insights: !!insights.write, links: !!links, requests: !!access?.request, invoices: !!access?.invoice, activity: finance || admin, people: admin };
  const firstAllowed = VIEWS.find((v) => allowed[v]);
  useEffect(() => { if (access && !allowed[view] && firstAllowed) go(firstAllowed); }, [access, canEnquiries, admin, insights.write, links]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (v, k, id, replace = false) => {
    const u = new URL(window.location.href);
    if (id && v !== 'enquiries') u.searchParams.set('id', id); else u.searchParams.delete('id');
    ['campaign', 'show'].forEach((p) => u.searchParams.delete(p)); // the Responses page's own
    if (v === 'enquiries') u.searchParams.delete('view'); else u.searchParams.set('view', v);
    window.history[replace ? 'replaceState' : 'pushState'](null, '', u);
    if (v === 'enquiries' && id) { setKind('all'); setStatus('any'); } // so the linked enquiry is in the list
    setOpenId(v === 'enquiries' ? id || null : null); setView(v); if (k) setKind(k); setNavOpen(false);
  };

  useEffect(() => {
    const onPop = () => {
      const p = new URLSearchParams(window.location.search);
      const v = p.get('view');
      setView(VIEWS.includes(v) ? v : 'enquiries');
      setOpenId((!v || v === 'enquiries') ? p.get('id') : null);
      setNavOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setNavOpen(false); };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('keydown', onKey); };
  }, []);

  const load = async () => {
    try { setRows(await api.list()); setError(''); } catch (e) { setError(e.message); }
  };
  useEffect(() => {
    if (!canEnquiries) return undefined;
    load();
    api.members().then(setMembers).catch(() => {});
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // keep ?id= in the address bar, so a row can be linked from the email or shared with the team
  useEffect(() => {
    if (view !== 'enquiries') return;
    const u = new URL(window.location.href);
    if (openId) u.searchParams.set('id', openId); else u.searchParams.delete('id');
    window.history.replaceState(null, '', u);
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const c = { all: 0, brand: 0, agency: 0, creator: 0, note: 0 };
    for (const r of rows || []) if (unread(r)) { c.all++; c[r.kind]++; }
    return c;
  }, [rows, seen]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (rows || []).filter((r) => {
      if (kind !== 'all' && r.kind !== kind) return false;
      if (status === 'open' ? !OPEN.includes(r.status) : status !== 'any' && r.status !== status) return false;
      if (owner === 'me' && r.assigned_to !== me.email) return false;
      if (owner === 'none' && r.assigned_to) return false;
      if (source !== 'any' && (campaignOf(r) || 'site') !== source) return false;
      if (words.length) {
        const hay = [r.name, r.email, r.phone, r.company, r.handle, r.other_handles, r.platform, r.location, r.content_type, r.role,
          ...(r.tags || []), ...(r.fields || []).map((f) => f.value)].join(' ').toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }, [rows, kind, status, owner, source, q, me.email]);
  // the forms that have sent something to this list, newest first
  const campaigns = useMemo(() => [...new Set((rows || []).filter((r) => kind === 'all' || r.kind === kind).map(campaignOf).filter(Boolean))], [rows, kind]);

  const open = rows?.find((r) => r.id === openId);
  const patchRow = (next) => setRows((rs) => rs.map((r) => (r.id === next.id ? next : r)));
  const dropRow = (id) => { setRows((rs) => rs.filter((r) => r.id !== id)); setOpenId(null); };
  const exportCsv = () => download(`vernacular-${kind === 'all' ? 'enquiries' : kind + 's'}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(shown));
  const creators = kind === 'creator';
  const title = KINDS.find(([k]) => k === kind)[1];
  const navItems = [
    onWorkspace && { id: 'workspace', label: 'Workspace' },
    canEnquiries && { id: 'enquiries', label: 'Enquiries', badge: counts.all, title: `${counts.all} not opened yet` },
    canEnquiries && { id: 'responses', label: 'Responses' },
    access?.request && { id: 'requests', label: finance || access?.manager ? 'Payment requests' : 'My requests', badge: reqCount, title: finance ? `${reqCount} waiting for you` : `${reqCount} waiting for approval` },
    access?.invoice && { id: 'invoices', label: 'Invoices' },
    insights.write && { id: 'insights', label: 'Articles & news' },
    links && { id: 'links', label: 'Links' },
    admin && { id: 'people', label: 'Team access' },
    (finance || admin) && { id: 'activity', label: 'Activity' },
  ].filter(Boolean);
  const navGlide = useSlideIndicator(navRef, `${view}:${navItems.length}:${reqCount}:${counts.all}`);

  return (
    <div className={`tm tm-app${navOpen ? ' nav-open' : ''}`}>
      <header className="tm-topbar">
        <div className="tm-topbar-left">
          <button type="button" className="tm-menu" aria-label="Show menu" aria-expanded={navOpen} onClick={() => setNavOpen((v) => !v)}><i /></button>
          <button type="button" className="tm-brand-btn" onClick={() => firstAllowed && go(firstAllowed)} aria-label="Vernacular Team home">
            <span className="tm-logo light" role="img" aria-label="Vernacular" />
            {api.demo && <span className="tm-demo-badge">demo</span>}
          </button>
        </div>

        <nav ref={navRef} className="tm-topbar-nav has-glide" aria-label="Workspace">
          {navItems.map((item) => {
            const on = view === item.id;
            return (
              <button key={item.id} type="button" className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} onMouseEnter={item.id === 'workspace' ? () => loadWorkspace().catch(() => {}) : undefined} onFocus={item.id === 'workspace' ? () => loadWorkspace().catch(() => {}) : undefined} onClick={() => (item.id === 'workspace' ? onWorkspace() : go(item.id))}>
                <span>{item.label}</span>
                {item.badge > 0 && <b title={item.title}>{badgeCount(item.badge)}</b>}
              </button>
            );
          })}
          <span
            className={`tm-nav-glide${navGlide.animate ? ' is-anim' : ''}`}
            aria-hidden="true"
            style={{
              opacity: navGlide.visible ? 1 : 0,
              width: `${navGlide.width}px`,
              transform: `translate3d(${navGlide.left}px, 0, 0)`,
            }}
          />
        </nav>

        <div className="tm-topbar-right">
          <div className="tm-me-inline" title={`${me.user_metadata?.full_name || who(me.email)} (${me.email})`}>
            <span>{me.user_metadata?.full_name || who(me.email)}</span>
            <small>{me.email}</small>
          </div>
          <button type="button" className="tm-signout-btn" onClick={() => api.signOut()}>Sign out</button>
        </div>
      </header>

      <div className="tm-nav-backdrop" onClick={() => setNavOpen(false)} aria-hidden={!navOpen} />
      <aside className="tm-mobile-drawer" aria-label="Mobile navigation" aria-hidden={!navOpen}>
        <div className="tm-mobile-head">
          <span className="tm-logo light" role="img" aria-label="Vernacular" />
          <button type="button" className="tm-mobile-close tm-x" aria-label="Close menu" onClick={() => setNavOpen(false)}>×</button>
        </div>
        <nav className="tm-mobile-nav">
          {navItems.map((item) => {
            const on = view === item.id;
            return (
              <button key={item.id} type="button" className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} onMouseEnter={item.id === 'workspace' ? () => loadWorkspace().catch(() => {}) : undefined} onFocus={item.id === 'workspace' ? () => loadWorkspace().catch(() => {}) : undefined} onClick={() => (item.id === 'workspace' ? onWorkspace() : go(item.id))}>
                <span>{item.label}</span>
                {item.badge > 0 && <b>{badgeCount(item.badge)}</b>}
              </button>
            );
          })}
        </nav>
        <div className="tm-mobile-foot">
          <span>{me.user_metadata?.full_name || who(me.email)}</span>
          <small>{me.email}</small>
          <button type="button" className="tm-link" onClick={() => api.signOut()}>Sign out</button>
        </div>
      </aside>

      {!access && (view !== 'enquiries' || !canEnquiries) && <main className="tm-main"><p className="tm-empty">Loading…</p></main>}
      {access && !firstAllowed && <main className="tm-main"><p className="tm-empty">You're on the team, but you haven't been given anything to use on this dashboard yet. Ask an admin to tick what you need under Team access.</p>{onWorkspace && <button type="button" className="tm-btn tm-btn-dark" onClick={onWorkspace}>Open the workspace</button>}</main>}
      {view === 'requests' && access?.request && <Requests api={api} me={me} access={access} onCount={setReqCount} menuButton={null} />}
      {view === 'people' && admin && <TeamAccess api={api} me={me} menuButton={null} onChanged={() => { loadAccess(); onTeamChanged(); }} />}
      {view === 'activity' && (finance || admin) && <Activity api={api} menuButton={null} onOpen={(v, id) => go(v, null, id)} />}
      {view === 'invoices' && access?.invoice && <Invoices api={api} me={me} menuButton={null} />}
      {view === 'links' && links && <LinksArea api={api} menuButton={null} />}
      {view === 'insights' && insights.write && <Insights api={api} me={me} rights={insights} menuButton={null} />}
      {view === 'responses' && canEnquiries && <Responses api={api} me={me} rows={rows} error={error} statusName={STATUS_NAME} onChange={patchRow} onReload={load} onSeen={markSeen} onEnquiry={(id) => go('enquiries', null, id)} download={download} />}
      {view === 'enquiries' && canEnquiries && <main className="tm-main">
        <section className="tm-chrome">
          <div className="tm-chrome-inner">
            <div className="tm-chrome-top">
              <div className="tm-chrome-title">
                <h1>{title}</h1>
                <p className="tm-chrome-sub">
                  {rows ? <><b>{shown.length}</b> of {rows.length} enquiries</> : 'Loading enquiries…'}
                </p>
              </div>
              <div className="tm-chrome-actions">
                <button type="button" className="tm-btn" onClick={load}>Refresh</button>
                <button type="button" className="tm-btn tm-btn-dark" onClick={exportCsv} disabled={!shown.length}>Export CSV</button>
                <ChromeEmblem
                  illo={kind === 'creator' ? 'ringlight' : kind === 'brand' ? 'megaphone' : kind === 'agency' ? 'billboard' : 'chat'}
                  accent={kind === 'creator' ? '#925CF8' : kind === 'agency' ? '#10D1EB' : kind === 'note' ? '#FDC319' : '#F75115'}
                  label={title}
                />
              </div>
            </div>

            <div className="tm-well">
              <div className="tm-well-search">
                <SearchIcon />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={creators ? 'Search name, handle, platform, city, content…' : 'Search name, company, email, message…'}
                  aria-label="Search enquiries"
                />
              </div>
              <span className="tm-well-div" />
              <SlidingTabs
                label="Status"
                value={status}
                onChange={setStatus}
                items={STATUS_FILTERS.map(([k, label]) => ({ key: k, label }))}
              />
              <span className="tm-well-div" />
              <div className="tm-well-popovers">
                <FilterPopover
                  heading="Enquiry type"
                  icon="filter"
                  value={kind}
                  defaultValue="all"
                  onChange={setKind}
                  options={KINDS.map(([k, label]) => ({ value: k, label: k === 'all' ? 'All types' : label, count: counts[k] || undefined }))}
                />
                <FilterPopover
                  heading="Owner"
                  icon="user"
                  value={owner}
                  defaultValue="anyone"
                  onChange={setOwner}
                  options={[
                    { value: 'anyone', label: 'Any owner' },
                    { value: 'me', label: 'Assigned to me' },
                    { value: 'none', label: 'Unassigned' },
                  ]}
                />
                {(campaigns.length > 0 || source !== 'any') && (
                  <FilterPopover
                    heading="Source form"
                    icon="filter"
                    value={source}
                    defaultValue="any"
                    onChange={setSource}
                    options={[
                      { value: 'any', label: 'Any form' },
                      { value: 'site', label: 'Website forms' },
                      ...[...new Set([...campaigns, ...(source === 'any' || source === 'site' ? [] : [source])])].map((c) => ({ value: c, label: c })),
                    ]}
                  />
                )}
              </div>
            </div>
          </div>
        </section>

        <div className="tm-body-wrap">
          {error && <p className="tm-error" role="alert">Couldn't load enquiries: {error}</p>}
          {!rows && !error && <p className="tm-empty">Loading enquiries…</p>}
          {rows && !shown.length && (
            <EmptyState
              illo={rows.length ? 'magnifier' : 'chat'}
              accent={rows.length ? '#FDC319' : '#F75115'}
              title={rows.length ? 'Nothing matches these filters' : 'No enquiries yet'}
              text={rows.length
                ? 'Try clearing your search or switching back to any status to see the rest of the desk.'
                : 'New brand briefs, agency notes, and creator applications appear here the moment someone submits a form on vernacularltd.com.'}
              action={rows.length ? (
                <button type="button" className="tm-btn" onClick={() => { setQ(''); setKind('all'); setStatus('any'); setOwner('anyone'); setSource('any'); }}>
                  Reset filters
                </button>
              ) : null}
            />
          )}
          {rows && shown.length > 0 && (
            <div className="tm-table-wrap">
              <table className="tm-table">
                <thead>
                  <tr>
                    <th scope="col">Received</th>
                    <th scope="col">Name</th>
                    {!creators && kind === 'all' && <th scope="col">Type</th>}
                    {creators ? (<>
                      <th scope="col">Handle</th><th scope="col">Platform</th><th scope="col">Followers</th><th scope="col">Based in</th>
                    </>) : (<>
                      <th scope="col">Company</th><th scope="col" className="tm-col-wide">About</th>
                    </>)}
                    <th scope="col">Status</th>
                    <th scope="col">Owner</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className={`${r.id === openId ? 'on' : ''}${unread(r) ? ' is-new' : ''}`}
                      onClick={() => setOpenId(r.id)}>
                      <td className="tm-when" title={fmtDate(r.created_at)}>{ago(r.created_at)}</td>
                      <td className="tm-name">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }}>{r.name || 'No name'}</button>
                        <small title={r.email || r.phone || ''}>{r.email || r.phone || ''}</small>
                        {campaignOf(r) && <span className="tm-src" title={campaignOf(r)}>{campaignOf(r)}</span>}
                      </td>
                      {!creators && kind === 'all' && <td><span className={`tm-kind k-${r.kind}`}>{KIND_ONE[r.kind]}</span></td>}
                      {creators ? (<>
                        <td>{r.handle || <span className="fx-none">—</span>}</td><td>{r.platform || <span className="fx-none">—</span>}</td><td>{r.followers || <span className="fx-none">—</span>}</td><td>{r.location || <span className="fx-none">—</span>}</td>
                      </>) : (<>
                        <td className="tm-company">{r.company || (r.kind === 'creator' ? r.handle : '') || <span className="fx-none">—</span>}</td>
                        <td className="tm-about"><span>{summary(r) || <span className="fx-none">—</span>}</span></td>
                      </>)}
                      <td><span className={`tm-status s-${r.status}`}>{STATUS_NAME[r.status]}</span></td>
                      <td className="tm-own">{who(r.assigned_to) || <span className="fx-none">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>}

      {view === 'enquiries' && canEnquiries && open && <Detail key={open.id} api={api} row={open} members={members} me={me} onChange={patchRow} onDelete={dropRow} onClose={() => setOpenId(null)} />}
      <Toaster position="bottom-right" />
    </div>
  );
}

function Detail({ api, row, members, me, onChange, onDelete, onClose }) {
  const [notes, setNotes] = useState(null);
  const [draft, setDraft] = useState('');
  const [tag, setTag] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const closeRef = useRef(null);

  const loadNotes = () => api.notes(row.id).then(setNotes).catch((e) => setErr(e.message));
  useEffect(() => {
    loadNotes();
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch, message) => {
    setBusy(true); setErr('');
    try {
      onChange(await api.update(row.id, patch));
      await loadNotes();
      if (message) toast.success(message);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const addNote = async (e) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setBusy(true); setErr('');
    try { await api.addNote(row.id, body, me.email); setDraft(''); await loadNotes(); toast.success('Note added'); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  const addTag = (e) => {
    e.preventDefault();
    const t = tag.trim().toLowerCase();
    setTag('');
    if (t && !row.tags.includes(t)) save({ tags: [...row.tags, t] }, `Tagged “${t}”`);
  };
  const remove = async () => {
    try { await api.remove(row.id); onDelete(row.id); toast.success('Enquiry deleted'); } catch (e) { setErr(e.message); }
  };
  const copyEmail = async () => {
    if (!row.email) return;
    try { await navigator.clipboard.writeText(row.email); toast.success('Copied email address'); } catch { /* clipboard blocked */ }
  };

  const owners = members.some((m) => m.email === row.assigned_to) || !row.assigned_to ? members : [...members, { email: row.assigned_to, name: who(row.assigned_to) }];
  const digits = (row.phone || '').replace(/[^\d+]/g, '');
  const wa = waLink(row.phone);

  return (
    <>
      <div className="tm-panel-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="tm-panel fx-panel" aria-label={`Enquiry from ${row.name || 'unknown'}`}>
      <header className="fx-panel-hero">
        <div className="fx-panel-top">
          <span className={`fx-panel-eyebrow k-${row.kind}`}>
            <i aria-hidden="true" />
            {KIND_ONE[row.kind]} enquiry
          </span>
          <button ref={closeRef} type="button" className="fx-panel-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <h2>{row.name || 'No name'}</h2>
        <p className="fx-panel-meta">
          {row.company || row.handle || ''}{(row.company || row.handle) ? ' · ' : ''}{fmtDate(row.created_at)}
        </p>
        <div className="fx-panel-amount" style={{ marginTop: 14 }}>
          <span className={`fx-badge s-${row.status}`}>{STATUS_NAME[row.status]}</span>
          {row.email && (
            <button type="button" className="tm-dark-chip" onClick={copyEmail}>
              {row.email} · Copy
            </button>
          )}
        </div>
      </header>

      <div className="tm-actions">
        {row.email && <a className="tm-btn tm-btn-dark" href={`mailto:${row.email}?subject=${encodeURIComponent('Re: ' + subjectFor(row))}`}>Reply by email</a>}
        {wa && <a className="tm-btn" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}
        {row.phone && <a className="tm-btn" href={`tel:${digits}`}>Call</a>}
      </div>

      <div className="tm-grid2">
        <label>
          <span>Status</span>
          <select value={row.status} disabled={busy} onChange={(e) => save({ status: e.target.value }, `Marked ${STATUS_NAME[e.target.value].toLowerCase()}`)}>
            {STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label>
          <span>Owner</span>
          <select value={row.assigned_to || ''} disabled={busy} onChange={(e) => save({ assigned_to: e.target.value || null }, e.target.value ? `Assigned to ${who(e.target.value)}` : 'Unassigned')}>
            <option value="">Unassigned</option>
            {owners.map((m) => <option key={m.email} value={m.email}>{m.name}{m.email === me.email ? ' (me)' : ''}</option>)}
          </select>
        </label>
      </div>

      <div className="tm-tags">
        <span className="tm-label">Tags</span>
        <div>
          {row.tags.map((t) => (
            <span key={t} className="tm-tag">{t}<button type="button" aria-label={`Remove tag ${t}`} onClick={() => save({ tags: row.tags.filter((x) => x !== t) })}>×</button></span>
          ))}
          <form onSubmit={addTag}><input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Add a tag" aria-label="Add a tag" maxLength={40} /></form>
        </div>
      </div>

      {err && <p className="tm-error" role="alert">{err}</p>}

      <section className="tm-answers" aria-label="What they sent">
        <h3>What they sent</h3>
        <dl>
          {row.fields.map((f, i) => (<div key={i}><dt>{f.label.trim()}</dt><dd>{f.value}</dd></div>))}
        </dl>
        <p className="tm-meta">{campaignOf(row) ? <>Sent through the <strong>{campaignOf(row)}</strong> form at {row.page}</> : <>Sent from {row.page || 'the website'}</>}{row.email_sent ? '' : ' · the email copy did not send'}</p>
      </section>

      <section className="tm-notes" aria-label="Notes and activity">
        <h3>Notes and activity</h3>
        {notes === null ? <p className="tm-meta">Loading…</p> : (
          <ol>
            {notes.length === 0 && <li className="tm-meta">No notes yet.</li>}
            {notes.map((n) => (
              <li key={n.id} className={n.kind === 'event' ? 'ev' : ''}>
                <p>{n.body}</p>
                <small>{who(n.author)} · {fmtDate(n.created_at)}
                  {n.kind === 'note' && n.author === me.email && (
                    <button type="button" className="tm-link" onClick={async () => { await api.removeNote(n.id); loadNotes(); }}>Delete</button>
                  )}
                </small>
              </li>
            ))}
          </ol>
        )}
        <form onSubmit={addNote} className="tm-compose">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a note for the team…" rows={3} maxLength={5000} aria-label="Add a note"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) addNote(e); }} />
          <button className="tm-btn tm-btn-dark" type="submit" disabled={busy || !draft.trim()}>Add note</button>
        </form>
      </section>

      <HoldButton label="Delete enquiry" holdingLabel="Keep holding to delete…" disabled={busy} onConfirm={remove} />
      </aside>
    </>
  );
}
