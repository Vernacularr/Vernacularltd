// Team access: who can sign in to /team (with Google or email/password) and what each person can use.
// Workspace, Enquiries, Content, Links, Line manager and Admin live on the team list; money rights live in finance_access.
// Uses compact role summary rows + a grouped slide-over permissions drawer (zero overflow on desktop & mobile).
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { fmtDate, who } from './shared.js';
import { SearchIcon } from './Filters.jsx';
import ResponseViewers from './ResponseViewers.jsx';
import { ChromeEmblem, HoldButton } from './BrandArt.jsx';

const FIN = ['can_request', 'can_approve', 'can_pay', 'can_invoice'];
const TEAM = ['can_workspace', 'can_all_tasks', 'can_enquiries', 'can_write_insights', 'can_approve_insights', 'can_edit_links', 'is_line_manager', 'is_admin'];
const SPACE_ITEMS = [
  ['space:projects', 'Projects & Deliverables', 'Client project pages, timelines, and deliverables tracker (off by default)'],
  ['space:playbook', 'Playbook', 'SOPs, templates, contracts & company tools (off by default)'],
  ['space:meetings', 'Meeting Notes', 'Agendas, attendees & synced action tasks (off by default)'],
  ['space:news', 'Daily News', 'Morning briefings & industry updates (off by default)'],
  ['space:hr_legal', 'HR & Legal', 'Employee policies, contracts & internal docs (off by default)'],
  ['space:ideas', 'Stupid Ideas', 'Creative pitches & experimental ideas (off by default)'],
  ['space:trends', 'Trend Spotting', 'Cultural signals & platform shifts (off by default)'],
  ['space:resources', 'Resources', 'Brand assets, creator tools & onboarding guides (off by default)'],
  ['space:shared', 'Shared Docs & Notes', 'Team working docs & personal scratchpads (off by default)'],
];
const ALL_DEFAULT_SPACES = [];

const GROUPS = [
  {
    title: 'Workspace',
    color: 'var(--blue)',
    items: [
      ['can_workspace', 'Workspace', 'Opens Vernacular HQ, personal Office desk, chat, files and Hollers. Off until you turn it on, for admins too'],
      ['can_all_tasks', 'All Tasks', 'Sees the company All Tasks sheet and Automations. Admins always have this'],
      ...SPACE_ITEMS,
    ],
  },
  {
    title: 'Enquiries & Content',
    color: 'var(--orange)',
    items: [
      ['can_enquiries', 'Enquiries', 'Sees and answers website enquiries'],
      ['can_write_insights', 'Writes articles and news', 'Writes articles and news stories, sends them for review and publishes them once approved'],
      ['can_approve_insights', 'Approves articles and news', 'Approves them or asks for changes. Nothing is published without this'],
      ['can_edit_links', 'Edits links & forms', 'Edits and publishes vernacularltd.com/links and campaign forms. Admins can too'],
    ],
  },
  {
    title: 'Finance',
    color: 'var(--green)',
    items: [
      ['can_request', 'Request payment', 'Asks for payments and refunds, sees their own requests'],
      ['is_line_manager', 'Line manager', 'Approves the requests sent to them before finance sees them. Their own requests go straight to finance'],
      ['can_approve', 'Approve payments', 'Sees every request, approves or rejects'],
      ['can_pay', 'Pay & upload receipts', 'Finance: pays approved requests and uploads the receipt'],
      ['can_invoice', 'Invoices', 'Makes and sees client invoices'],
    ],
  },
  {
    title: 'Administration',
    color: 'var(--black)',
    items: [
      ['is_admin', 'Admin', 'Adds people, changes what they can use, and reads the activity log'],
    ],
  },
];

function summarizeRoles(a, f) {
  const chips = [];
  if (a.is_admin) chips.push({ label: 'Admin', accent: true });
  if (f && (f.can_approve || f.can_pay || f.can_invoice)) {
    const bits = [f.can_approve && 'Approve', f.can_pay && 'Pay', f.can_invoice && 'Invoices'].filter(Boolean);
    chips.push({ label: `Finance · ${bits.join(', ')}`, color: 'var(--green)' });
  } else if (a.is_line_manager) {
    chips.push({ label: 'Line manager', color: 'var(--yellow)' });
  } else if (f?.can_request) {
    chips.push({ label: 'Requests', color: 'var(--faint)' });
  }
  if (a.can_write_insights || a.can_approve_insights || a.can_edit_links) {
    const bits = [
      a.can_approve_insights ? 'Approves content' : a.can_write_insights && 'Content',
      a.can_edit_links && 'Links',
    ].filter(Boolean);
    chips.push({ label: bits.join(' · '), color: 'var(--purple)' });
  }
  if (a.can_enquiries) chips.push({ label: 'Enquiries', color: 'var(--orange)' });
  if (a.can_workspace) chips.push({ label: a.can_all_tasks && !a.is_admin ? 'Workspace · All Tasks' : 'Workspace', color: 'var(--blue)' });
  return chips;
}

export default function TeamAccess({ api, me, menuButton, onChanged }) {
  const [team, setTeam] = useState(null);
  const [fin, setFin] = useState({});
  const [email, setEmail] = useState('');
  const [q, setQ] = useState('');
  const [openEmail, setOpenEmail] = useState(null);
  const [viewers, setViewers] = useState(false); // the Form responses list
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const closeRef = useRef(null);

  const load = async () => {
    try {
      const [t, f] = await Promise.all([api.team.list(), api.access.list()]);
      setTeam(t);
      setFin(Object.fromEntries(f.map((a) => [a.email, a])));
    } catch (e) { setErr(e.message); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!openEmail) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') setOpenEmail(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openEmail]);

  const add = async (e) => {
    e.preventDefault();
    const v = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { setErr('Enter their Google account email, like name@gmail.com or name@vernacularltd.com.'); return; }
    if (team?.some((a) => a.email === v)) { setErr('They are already on the team. Click their name below to edit access.'); setOpenEmail(v); return; }
    setErr(''); setBusy('add');
    try {
      await api.team.add(v);
      setEmail('');
      await load();
      setOpenEmail(v);
    } catch (e2) { setErr(e2.message); }
    setBusy('');
  };

  // the value a box shows: approvers and finance can always request payment
  const spacesOf = (a) => (Array.isArray(a.ws_spaces) ? a.ws_spaces : ALL_DEFAULT_SPACES);
  const value = (a, k) => {
    if (k.startsWith('space:')) return !!(a.is_admin || spacesOf(a).includes(k.slice(6)));
    if (k === 'can_all_tasks') return !!(a.is_admin || a.can_all_tasks || spacesOf(a).includes('all_tasks'));
    if (TEAM.includes(k)) return !!a[k];
    const f = fin[a.email];
    if (k === 'can_request') return !!(f && (f.can_request || f.can_approve || f.can_pay));
    return !!f?.[k];
  };
  const locked = (a, k) => ((k === 'can_all_tasks' || k.startsWith('space:')) && !!a.is_admin) || (k === 'can_request' && !!(fin[a.email]?.can_approve || fin[a.email]?.can_pay));

  const toggle = async (a, k) => {
    setErr(''); setBusy(a.email + k);
    try {
      if (k.startsWith('space:')) {
        const sid = k.slice(6);
        const cur = spacesOf(a);
        const nextSpaces = cur.includes(sid) ? cur.filter((x) => x !== sid) : [...cur, sid];
        const next = await api.team.update(a.email, { ws_spaces: nextSpaces });
        setTeam((l) => l.map((x) => (x.email === a.email ? next : x)));
      } else if (TEAM.includes(k)) {
        const patch = { [k]: !a[k] };
        if (k === 'can_all_tasks') {
          const cur = spacesOf(a);
          patch.ws_spaces = !a[k] ? (cur.includes('all_tasks') ? cur : [...cur, 'all_tasks']) : cur.filter((x) => x !== 'all_tasks');
        }
        const next = await api.team.update(a.email, patch);
        setTeam((l) => l.map((x) => (x.email === a.email ? next : x)));
      } else {
        const f = fin[a.email];
        const turnOn = !value(a, k);
        if (!f) {
          const next = await api.access.add(a.email, { can_request: true, can_approve: false, can_pay: false, can_invoice: false, [k]: true, ...(k === 'can_invoice' ? { can_request: false } : {}) });
          setFin((m) => ({ ...m, [a.email]: next }));
        } else {
          const patch = { [k]: turnOn };
          if ((k === 'can_approve' || k === 'can_pay') && turnOn) patch.can_request = true;
          const after = { ...f, ...patch };
          if (!FIN.some((x) => after[x])) {
            await api.access.remove(a.email);
            setFin((m) => { const n = { ...m }; delete n[a.email]; return n; });
          } else {
            const next = await api.access.update(a.email, patch);
            setFin((m) => ({ ...m, [a.email]: next }));
          }
        }
      }
      onChanged?.();
    } catch (e) { setErr(e.message); }
    setBusy('');
  };

  const remove = async (a) => {
    setErr(''); setBusy(a.email);
    try {
      if (fin[a.email]) await api.access.remove(a.email);
      await api.team.remove(a.email);
      if (openEmail === a.email) setOpenEmail(null);
      await load();
      toast.success(`Removed ${who(a.email)}`);
    } catch (e) { setErr(e.message); await load(); }
    setBusy('');
  };

  const approvers = Object.values(fin).filter((f) => f.can_approve).length;
  const payers = Object.values(fin).filter((f) => f.can_pay).length;
  const managers = (team || []).filter((a) => a.is_line_manager).length;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (team || []).filter((a) => !words.length || words.every((w) => `${who(a.email)} ${a.email}`.toLowerCase().includes(w)));
  const active = (team || []).find((a) => a.email === openEmail) || null;

  return (
    <>
      <main className="tm-main">
        <section className="tm-chrome">
          <div className="tm-chrome-inner">
            <div className="tm-chrome-top">
              <div className="tm-chrome-title">
                <h1>Team access</h1>
                <p className="tm-chrome-sub">
                  {team ? <><b>{team.length}</b> {team.length === 1 ? 'person' : 'people'} · click any person to change what they can use</> : 'Loading team…'}
                </p>
              </div>
              <div className="tm-chrome-actions">
                <button type="button" className="tm-btn" onClick={() => { setOpenEmail(null); setViewers(true); }}>Form responses</button>
                <ChromeEmblem illo="megaphone" accent="#F75115" label="Team access" />
              </div>
            </div>

            <div className="tm-well">
              <form onSubmit={add} style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 320px', minWidth: 0, flexWrap: 'wrap' }}>
                <div className="tm-well-search" style={{ flex: '1 1 220px' }}>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Add Google email (e.g. name@vernacularltd.com)"
                    aria-label="Email to add"
                  />
                </div>
                <button className="tm-btn tm-btn-dark" style={{ height: 32, padding: '0 12px', fontSize: 13 }} type="submit" disabled={!email.trim() || busy === 'add'}>
                  {busy === 'add' ? 'Adding…' : 'Give access'}
                </button>
              </form>
              {team && team.length > 6 && (
                <>
                  <span className="tm-well-div" />
                  <div className="tm-well-search" style={{ flex: '0 1 240px' }}>
                    <SearchIcon />
                    <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter people…" aria-label="Filter team members" />
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

        <div className="tm-body-wrap">
          {err && <p className="tm-error" role="alert">{err}</p>}
          {!team && !err && <p className="tm-empty">Loading…</p>}

          {team && (
            <div className="tm-table-wrap">
              <table className="tm-table">
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Access & roles</th>
                    <th scope="col">Added</th>
                    <th scope="col" className="tm-end">Manage</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a) => {
                    const chips = summarizeRoles(a, fin[a.email]);
                    return (
                      <tr key={a.email} className={openEmail === a.email ? 'on' : ''} onClick={() => setOpenEmail(a.email)}>
                        <td className="tm-name">
                          <button type="button" onClick={(e) => { e.stopPropagation(); setOpenEmail(a.email); }}>
                            {who(a.email)}{a.email === me.email ? ' (you)' : ''}
                          </button>
                          <small title={a.email}>{a.email}</small>
                        </td>
                        <td>
                          <div className="tm-role-chips">
                            {chips.length ? chips.map((c) => (
                              <span key={c.label} className={`tm-role-chip${c.accent ? ' accent' : ''}`}>
                                {c.color && <i style={{ background: c.color }} />}
                                {c.label}
                              </span>
                            )) : <span className="fx-none">No areas enabled yet</span>}
                          </div>
                        </td>
                        <td className="tm-when">
                          {fmtDate(a.added_at)}
                          {a.added_by && a.added_by !== 'setup' && <small>by {who(a.added_by)}</small>}
                        </td>
                        <td className="tm-end">
                          <button type="button" className="tm-btn" style={{ height: 30, padding: '0 10px', fontSize: 12.5 }} onClick={(e) => { e.stopPropagation(); setOpenEmail(a.email); }}>
                            Edit access
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {team && !team.some((a) => a.can_workspace) && <p className="fx-hint">Nobody can open the workspace yet. Click a person and turn on "Workspace".</p>}
            {team && approvers === 0 && <p className="fx-hint">Nobody can approve payment requests yet. Enable "Approve payments" for someone.</p>}
            {team && approvers === 1 && <p className="fx-hint">With one approver, their own requests can't be approved. Enable "Approve payments" for a second person.</p>}
            {team && managers === 0 && <p className="fx-hint">Nobody is a line manager yet, so nobody else can request payment. Enable "Line manager" for first-step approvers.</p>}
            {team && payers === 0 && <p className="fx-hint">Nobody can pay approved requests yet. Enable "Pay & upload receipts" for finance.</p>}
          </div>
        </div>
      </main>

      {viewers && <ResponseViewers api={api} onClose={() => setViewers(false)} />}

      {active && (
        <>
          <div className="tm-panel-backdrop" onClick={() => setOpenEmail(null)} aria-hidden="true" />
          <aside className="tm-panel fx-panel" aria-label={`Permissions for ${active.email}`}>
            <header className="fx-panel-hero fx-panel-hero-compact">
              <div className="fx-panel-top">
                <span className="fx-panel-eyebrow">
                  <i aria-hidden="true" />
                  Team permissions
                </span>
                <button ref={closeRef} type="button" className="fx-panel-x" onClick={() => setOpenEmail(null)} aria-label="Close">×</button>
              </div>
              <h2>{who(active.email)}{active.email === me.email ? ' (you)' : ''}</h2>
              <p className="fx-panel-meta">{active.email}</p>
            </header>

            {err && <p className="tm-error" role="alert">{err}</p>}

            {GROUPS.map((grp) => (
              <div key={grp.title} className="tm-perm-group">
                <div className="tm-perm-group-title">
                  <i style={{ background: grp.color }} />
                  <span>{grp.title}</span>
                </div>
                <div className="tm-perm-list">
                  {grp.items.map(([k, label, hint]) => {
                    const checked = value(active, k);
                    const isLocked = locked(active, k);
                    const disabled = isLocked || busy === active.email + k || busy === active.email;
                    return (
                      <label key={k} className={`tm-perm-row${checked ? ' on' : ''}${isLocked ? ' locked' : ''}`}>
                        <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggle(active, k)} />
                        <div>
                          <b>{label}</b>
                          <small>{isLocked ? (a.is_admin ? 'Admins always have access to every Workspace space.' : 'Approvers and finance can always request payment.') : hint}</small>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}

            <HoldButton
              label={`Remove ${who(active.email)} from the team`}
              holdingLabel="Keep holding to remove…"
              disabled={busy === active.email}
              onConfirm={() => remove(active)}
            />
          </aside>
        </>
      )}
    </>
  );
}
