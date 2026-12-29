// Vernacular HQ Entrance (Expressive Studio Welcome, Find·Make·Move Manifesto, Always-Open Doors,
// Access-Controlled Spaces Gallery, LockedSpace Gate & Admin Space Permissions Drawer)
// + Playbook & Nested Collaborative Pages Hub + Project Docs/Meetings tabs.
import { useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Dialog, Faces, HighlightedText, Icon, Rich, Steps, WsIllo, addDays, cx, dayName, iso, size, useLink, useStore } from './kit.jsx';
import { HoldButton } from '../BrandArt.jsx';
import { Nav } from './nav.js';
import { StatusMark, formatDue, shortDate } from './TaskCells.jsx';
import { EmptyTasks, GlidingTabs, NewTaskDialog } from './Tasks.jsx';
import { KIND, KIND_ICON, MAX_MB, about, add, googlePreviewUrl, linkCard } from './files.js';
import { openFile } from './Chat.jsx';
import { HighlightCommentLayer, InlineCommentPopover, InlineCommentsDrawer, MentionInput, groupThreads } from './InlineComments.jsx';
import PageEditor from './PageEditor.jsx';

export const DOC_SCOPES = [
  { id: 'playbook', space: 'playbook', icon: 'file-text', label: 'Playbook', desc: 'SOPs, templates, handbooks & company tools' },
  { id: 'meeting', space: 'meetings', icon: 'users-three', label: 'Meeting Notes', desc: 'Agendas, attendees & synced action tasks' },
  { id: 'news', space: 'news', icon: 'bell', label: 'Daily News', desc: 'Morning marketing briefings & industry signals' },
  { id: 'hr', space: 'hr', icon: 'users-three', label: 'HR', desc: 'People ops, onboarding, leave policies & employee records' },
  { id: 'legal', space: 'legal', icon: 'lock-simple', label: 'Legal', desc: 'Contracts, NDAs, compliance & client agreements' },
  { id: 'ideas', space: 'ideas', icon: 'smiley', label: 'Stupid Ideas', desc: 'Wild pitches, experiments & creative sparks' },
  { id: 'trends', space: 'trends', icon: 'magnifying-glass', label: 'Trend Spotting', desc: 'Cultural moments, viral formats & platform shifts' },
  { id: 'resources', space: 'resources', icon: 'link', label: 'Resources', desc: 'Brand assets, creator tools & onboarding guides' },
  { id: 'shared', space: 'shared', icon: 'file-text', label: 'Shared Docs', desc: 'Team briefs, plans & working docs' },
  { id: 'private', space: 'shared', icon: 'lock-simple', label: 'Private', desc: 'Strictly yours — scratchpad & 1:1 notes' },
];

export const ADMIN_SPACES = [
  { id: 'projects', accent: '#F75115', icon: 'briefcase', kind: 'projects', scope: null, core: true, label: 'Projects & Deliverables', desc: 'Client project pages, studio checklists, tasks & influencer deliverables' },
  { id: 'all_tasks', accent: '#171715', icon: 'check-square', kind: 'all_tasks', scope: null, core: true, label: 'All Tasks & Automations', desc: 'Company-wide task sheet, deadline accountability & recurring rules' },
  { id: 'playbook', accent: '#025BE0', icon: 'file-text', kind: 'docs', scope: 'playbook', core: false, label: 'Playbook', desc: 'SOPs, templates, handbooks & company operating manuals' },
  { id: 'meetings', accent: '#07A11C', icon: 'users-three', kind: 'docs', scope: 'meeting', core: false, label: 'Meeting Notes', desc: 'Agendas, attendees & two-way synced action points' },
  { id: 'news', accent: '#FDC319', icon: 'bell', kind: 'docs', scope: 'news', core: false, label: 'Daily News', desc: 'Morning marketing briefings & cultural industry signals' },
  { id: 'hr', accent: '#925CF8', icon: 'users-three', kind: 'docs', scope: 'hr', core: false, label: 'HR', desc: 'People ops, onboarding, leave policies & employee records' },
  { id: 'legal', accent: '#45433F', icon: 'lock-simple', kind: 'docs', scope: 'legal', core: false, label: 'Legal', desc: 'Contracts, NDAs, compliance & client agreements' },
  { id: 'ideas', accent: '#F75115', icon: 'smiley', kind: 'docs', scope: 'ideas', core: false, label: 'Stupid Ideas', desc: 'Wild creative pitches, experiments & moonshots' },
  { id: 'trends', accent: '#10D1EB', icon: 'magnifying-glass', kind: 'docs', scope: 'trends', core: false, label: 'Trend Spotting', desc: 'Cultural moments, viral formats & platform shifts' },
  { id: 'resources', accent: '#171715', icon: 'link', kind: 'docs', scope: 'resources', core: false, label: 'Resources', desc: 'Brand assets, creator tools & onboarding guides' },
  { id: 'shared', accent: '#45433F', icon: 'file-text', kind: 'docs', scope: 'shared', core: false, label: 'Shared Docs & Notes', desc: 'Collaborative working docs & your private scratchpad' },
];

export const SPACE_META = Object.fromEntries(ADMIN_SPACES.map((x) => [x.id, x]));

const SPACE_ACCENTS = [
  ['#F75115', 'Vernacular Orange'],
  ['#025BE0', 'Studio Blue'],
  ['#07A11C', 'Studio Green'],
  ['#FDC319', 'Warm Yellow'],
  ['#925CF8', 'Studio Purple'],
  ['#10D1EB', 'Cyan'],
  ['#45433F', 'Graphite'],
  ['#171715', 'Obsidian'],
];

function catalogOf(s) {
  return Array.isArray(s?.spaceCatalog) && s.spaceCatalog.length ? s.spaceCatalog : ADMIN_SPACES;
}

function docScopesOf(s) {
  const cat = catalogOf(s).filter((x) => x.kind === 'docs');
  const out = cat.map((sp) => ({
    id: sp.scope || sp.id,
    space: sp.id,
    icon: sp.icon || 'file-text',
    label: sp.label,
    desc: sp.desc || '',
    accent: sp.accent || '#F75115',
  }));
  if (cat.some((x) => x.id === 'shared')) {
    out.push({ id: 'private', space: 'shared', icon: 'lock-simple', label: 'Private', desc: 'Strictly yours — scratchpad & 1:1 notes' });
  }
  return out;
}

const DEFAULT_PROFILE = {
  tagline: 'We help brands be believed, not just seen.',
  welcome_title: 'Welcome to Vernacular.',
  welcome_body: 'Vernacular is a brand, marketing and studio company in Lagos. We find the language your people already trust and build your brand around it — then we make work that stops the scroll, and move it through the communities who inspired it.',
  contact_email: 'contact@vernacularltd.com',
  contact_phone: '',
  contact_address: 'Lagos, Nigeria',
};

function greeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

function lagosTime() {
  return new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' });
}

// Per-element pointer coordinates for specular Studio Console hover sheen (no parent CSS var thrash)
function trackSheen(e) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
}

// ── LOCKED SPACE GATE (Request access when admin hasn't enabled a space yet) ──
export function LockedSpace({ spaceId, title, desc, targetType = 'space', targetKey, onBack }) {
  const s = useStore(), nav = useContext(Nav);
  const meta = catalogOf(s).find((x) => x.id === spaceId) || SPACE_META[spaceId] || { label: title || spaceId, desc: desc || 'This space is managed by Vernacular admins.' };
  const label = title || meta.label;
  const detail = desc || meta.desc;
  const reqKey = targetKey || spaceId;
  const pending = s.pendingRequest(targetType, reqKey);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const out = await s.requestAccess(targetType, reqKey, note.trim());
    setBusy(false);
    if (out) { setNote(''); s.say(`Access requested for ${label}`); }
  };

  return (
    <div className="vt-canvas vhq-lock-stage">
      <section className="vhq-lock-card" aria-label={`${label} access required`}>
        <header className="vhq-lock-head">
          <div className="vhq-lock-eye">
            <Icon n="lock-simple" />
            <span>Access required</span>
          </div>
          <h2>{label}</h2>
          <p>{detail}</p>
          <Steps />
        </header>

        <div className="vhq-lock-body">
          {pending ? (
            <div className="vhq-lock-sent">
              <div className="vhq-lock-status">
                <span className="vt-sq" style={{ '--sqc': '#FDC319', width: 9, height: 9 }} />
                <strong>Access requested · Waiting for an admin</strong>
              </div>
              <p>We notified Vernacular admins{pending.at ? ` (${dayName(pending.at)})` : ''}. This space unlocks automatically the moment you’re approved.</p>
              {pending.note && <blockquote className="vhq-lock-quote">“{pending.note}”</blockquote>}
              <div className="vhq-lock-acts">
                <button type="button" className="btn dark" onClick={() => (onBack ? onBack() : nav.go({ v: 'hq' }))}>
                  Back to Vernacular HQ
                </button>
              </div>
            </div>
          ) : (
            <form className="vhq-lock-form" onSubmit={submit}>
              <p>Only teammates granted access by an admin can open <strong>{label}</strong>. Send a quick request below and an admin can unlock it in one click.</p>
              <label className="vhq-lock-lbl">
                <span>Note for the admin <em>(optional)</em></span>
                <input
                  type="text"
                  className="inp"
                  maxLength={300}
                  placeholder={`e.g. Joining ${label} for this week’s deliverables…`}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <div className="vhq-lock-acts">
                <button type="submit" className="btn orange" disabled={busy}>
                  <Icon n="lock-simple" />
                  <span>{busy ? 'Sending request…' : `Request access to ${label}`}</span>
                </button>
                <button type="button" className="btn" onClick={() => (onBack ? onBack() : nav.go({ v: 'hq' }))}>
                  Back to Vernacular HQ
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

// ── CREATE NEW STUDIO SPACE DIALOG (Admin only) ──
function NewSpaceDialog({ onClose, onCreated }) {
  const s = useStore();
  const [label, setLabel] = useState('');
  const [desc, setDesc] = useState('');
  const [accent, setAccent] = useState('#F75115');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!label.trim() || busy) return;
    setBusy(true);
    const out = await s.createSpace({ label: label.trim(), desc: desc.trim(), accent });
    setBusy(false);
    if (out) {
      s.say(`Created studio space “${out.label}”`);
      onCreated?.(out);
      onClose();
    }
  };

  return (
    <Dialog className="vt-modal vdoc-modal" aria-label="New studio space" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="vt-modal-body">
          <div className="vdoc-m-head">
            <div>
              <h3>New studio space</h3>
              <p>Starts locked by default. Admins can grant access to teammates at any time.</p>
            </div>
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
          <label className="sl">
            Space name
            <input
              className="inp"
              autoFocus
              maxLength={80}
              placeholder="e.g. Finance, Brand Strategy, Partnerships"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              required
            />
          </label>
          <label className="sl">
            Description <small>(optional)</small>
            <input
              className="inp"
              maxLength={240}
              placeholder="What lives inside this studio space?"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          </label>
          <div className="sl">
            <span>Accent color</span>
            <div className="vsp-swatches" role="radiogroup" aria-label="Space accent color">
              {SPACE_ACCENTS.map(([hex, nm]) => (
                <button
                  key={hex}
                  type="button"
                  role="radio"
                  aria-checked={accent === hex}
                  aria-label={nm}
                  title={nm}
                  className={cx('vsp-sw', accent === hex && 'on')}
                  style={{ '--swc': hex }}
                  onClick={() => setAccent(hex)}
                >
                  {accent === hex && <Icon n="check" />}
                </button>
              ))}
            </div>
          </div>
        </div>
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn orange" disabled={!label.trim() || busy}>{busy ? 'Creating…' : 'Create space'}</button>
        </footer>
      </form>
    </Dialog>
  );
}

// ── ADMIN SPACE ACCESS, REQUESTS & SPACE MANAGER RIGHT-HAND SIDE PEEK ──
export function SpaceAccessPeek({ onClose, initialTab = 'requests', onNewSpace }) {
  const s = useStore();
  const [tab, setTab] = useState(initialTab);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState(() => (s.teamSpaces || []).find((t) => !t.admin)?.email || (s.teamSpaces || [])[0]?.email || null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const catalog = catalogOf(s);
  const reqs = s.accessRequests || [];
  const members = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return (s.teamSpaces || []).filter((t) => !ql || t.name.toLowerCase().includes(ql) || t.email.toLowerCase().includes(ql));
  }, [s.teamSpaces, q]);

  const activeMember = members.find((m) => m.email === selected) || (s.teamSpaces || []).find((m) => m.email === selected) || null;

  const resolve = async (req, approve) => {
    setBusy(req.id);
    const out = await s.resolveAccessRequest(req.id, approve);
    setBusy('');
    if (out) s.say(approve ? `Approved ${s.first(req.who)} for ${req.label}` : `Declined request from ${s.first(req.who)}`);
  };

  const toggleSpace = async (member, spaceId) => {
    if (member.admin) return;
    const has = (member.spaces || []).includes(spaceId);
    const lbl = catalog.find((x) => x.id === spaceId)?.label || spaceId;
    setBusy(`${member.email}:${spaceId}`);
    const out = await s.setSpaceAccess(member.email, spaceId, !has);
    setBusy('');
    if (out) s.say(`${!has ? 'Unlocked' : 'Locked'} ${lbl} for ${member.name.split(' ')[0]}`);
  };

  const setBulk = async (member, grantAll) => {
    if (member.admin) return;
    setBusy(`${member.email}:bulk`);
    const next = grantAll ? catalog.map((x) => x.id) : [];
    const out = await s.setSpaceAccessBulk(member.email, next);
    setBusy('');
    if (out) s.say(grantAll ? `Granted all spaces to ${member.name.split(' ')[0]}` : `Locked all extra spaces for ${member.name.split(' ')[0]}`);
  };

  const removeSpace = async (sp) => {
    setBusy(`del:${sp.id}`);
    const ok = await s.deleteSpace(sp.id);
    setBusy('');
    if (ok) s.say(`Deleted space “${sp.label}”`);
  };

  return (
    <div className="vt-peek-bg" onClick={onClose}>
      <aside className="vt-peek" role="dialog" aria-label="Manage workspace access" onClick={(e) => e.stopPropagation()}>
        <header className="vt-peek-h">
          <div className="vt-peek-crumb">
            <span className="vt-crumb-root">Admin · Workspace spaces &amp; access</span>
          </div>
          <div className="vt-peek-acts">
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
        </header>

        <div className="vt-vbar" style={{ padding: '0 22px' }}>
          <GlidingTabs
            items={[
              { id: 'requests', label: 'Requests', count: reqs.length },
              { id: 'team', label: 'Team permissions', count: (s.teamSpaces || []).length },
              { id: 'spaces', label: 'Studio spaces', count: catalog.length },
            ]}
            value={tab}
            onChange={setTab}
            label="Access management tabs"
          />
        </div>

        <div className="vt-peek-body">
          <p className="vt-auto-intro">Every space starts locked except Vernacular HQ, General Chat, and personal Office. Create spaces or grant permissions below.</p>
          {tab === 'requests' ? (
            reqs.length > 0 ? (
              <div className="vhq-req-list">
                {reqs.map((r) => (
                  <div key={r.id} className="vhq-req-item">
                    <div className="vhq-req-top">
                      <Av p={s.person(r.who)} size={28} status={false} />
                      <div className="vhq-req-info">
                        <strong>{s.person(r.who).name}</strong>
                        <small>Requested <b>{r.label}</b> · {dayName(r.at)}</small>
                      </div>
                    </div>
                    {r.note && <p className="vhq-req-note">“{r.note}”</p>}
                    <div className="vhq-req-acts">
                      <button type="button" className="btn dark" disabled={busy === r.id} onClick={() => resolve(r, true)}>
                        <Icon n="check" /><span>Approve</span>
                      </button>
                      <button type="button" className="btn" disabled={busy === r.id} onClick={() => resolve(r, false)}>
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyTasks title="No pending access requests" text="When a teammate requests access to a restricted space, it appears here immediately." />
            )
          ) : tab === 'spaces' ? (
            <div className="vsp-mgr">
              <div className="vsp-mgr-head">
                <strong>All studio spaces ({catalog.length})</strong>
                {onNewSpace && (
                  <button type="button" className="btn orange" onClick={onNewSpace}>
                    <Icon n="plus" /><span>New space</span>
                  </button>
                )}
              </div>
              <div className="vhq-perm-list">
                {catalog.map((sp) => (
                  <div key={sp.id} className="vhq-perm-row vsp-row">
                    <span className="vsp-dot" style={{ background: sp.accent || '#F75115' }} aria-hidden="true" />
                    <div className="vhq-perm-t">
                      <strong>{sp.label}</strong>
                      <small>{sp.desc || 'Studio doc space'}</small>
                    </div>
                    {sp.core ? (
                      <span className="vt-dtag">Core</span>
                    ) : (
                      <HoldButton
                        label="Delete"
                        holdingLabel="Hold…"
                        className="btn vsp-del-btn"
                        disabled={busy === `del:${sp.id}`}
                        onConfirm={() => removeSpace(sp)}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="vhq-perm-wrap">
              <div className="vp-tree-search" style={{ border: '1px solid var(--line)', borderRadius: 4 }}>
                <Icon n="magnifying-glass" />
                <input value={q} placeholder="Filter teammates…" aria-label="Filter teammates" onChange={(e) => setQ(e.target.value)} />
                {q && <button type="button" aria-label="Clear" onClick={() => setQ('')}><Icon n="x" /></button>}
              </div>

              <div className="vhq-perm-people">
                {members.map((m) => (
                  <button
                    key={m.email}
                    type="button"
                    className={cx('vhq-perm-person', activeMember?.email === m.email && 'on')}
                    onClick={() => setSelected(m.email)}
                  >
                    <Av p={s.person(m.email)} size={24} status={false} />
                    <span className="trunc">{m.name}</span>
                    {m.admin ? <em className="vhq-badge-admin">Admin</em> : <small className="num">{(m.spaces || []).length}/{catalog.length}</small>}
                  </button>
                ))}
              </div>

              {activeMember && (
                <div className="vhq-perm-sheet">
                  <div className="vhq-perm-head-row">
                    <div className="vhq-perm-head">
                      <strong>{activeMember.name}</strong>
                      <small>{activeMember.admin ? 'Admins always have full access to every space.' : activeMember.workspace ? 'HQ, General Chat & Office are always open.' : 'Workspace is currently off in Team access.'}</small>
                    </div>
                    {!activeMember.admin && (
                      <div className="vhq-perm-bulk">
                        <button type="button" className="vt-ctl pick" disabled={busy === `${activeMember.email}:bulk`} onClick={() => setBulk(activeMember, true)}>Grant all</button>
                        <button type="button" className="vt-ctl" disabled={busy === `${activeMember.email}:bulk`} onClick={() => setBulk(activeMember, false)}>Lock all</button>
                      </div>
                    )}
                  </div>
                  <div className="vhq-perm-list">
                    {catalog.map((sp) => {
                      const on = activeMember.admin || (activeMember.spaces || []).includes(sp.id);
                      const isBusy = busy === `${activeMember.email}:${sp.id}` || busy === `${activeMember.email}:bulk`;
                      return (
                        <div key={sp.id} className="vhq-perm-row">
                          <div className="vhq-perm-t">
                            <strong>{sp.label}</strong>
                            <small>{sp.desc}</small>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={on}
                            aria-label={`${sp.label} access for ${activeMember.name}`}
                            disabled={activeMember.admin || isBusy}
                            className={cx('vt-sw', on && 'on')}
                            onClick={() => toggleSpace(activeMember, sp.id)}
                          >
                            <i />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

// ── VERNACULAR HQ — EXPRESSIVE STUDIO ENTRANCE (v = 'hq') ──
export function VernacularHQ({ onOpenTask }) {
  const s = useStore(), nav = useContext(Nav);
  const [posting, setPosting] = useState(false);
  const [kind, setKind] = useState('announcement');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [newTask, setNewTask] = useState(false);
  const [accessTab, setAccessTab] = useState(null);
  const [editingHq, setEditingHq] = useState(false);
  const [hqCommentsOpen, setHqCommentsOpen] = useState(false);
  const [hqFocusAnchor, setHqFocusAnchor] = useState(null);
  const [newSpaceOpen, setNewSpaceOpen] = useState(false);
  const [hqForm, setHqForm] = useState(DEFAULT_PROFILE);
  const [resolving, setResolving] = useState('');
  const [nowClock, setNowClock] = useState(() => lagosTime());

  useEffect(() => {
    const iv = setInterval(() => setNowClock(lagosTime()), 30e3);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    s.loadHq();
    if (s.tasks === null) s.loadTasks();
    if (s.pages === null) s.loadPages();
    s.loadInlineComments('hq', 'hq');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const profile = s.hq?.profile || DEFAULT_PROFILE;
  const openEditHq = () => {
    setHqForm({
      tagline: profile.tagline || DEFAULT_PROFILE.tagline,
      welcome_title: profile.welcome_title || DEFAULT_PROFILE.welcome_title,
      welcome_body: profile.welcome_body || DEFAULT_PROFILE.welcome_body,
      contact_email: profile.contact_email || '',
      contact_phone: profile.contact_phone || '',
      contact_address: profile.contact_address || '',
    });
    setEditingHq(true);
  };
  const saveHq = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const out = await s.saveHqProfile(hqForm);
    setBusy(false);
    if (out) { setEditingHq(false); s.say('Vernacular HQ updated'); }
  };

  const today = iso();
  const next7 = addDays(today, 7);
  const myTasks = useMemo(
    () => (s.tasks || [])
      .filter((t) => !t.p && t.status !== 'done' && (t.who?.includes(s.me) || t.inf?.includes(s.me)))
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')),
    [s.tasks, s.me],
  );
  const nextUp = myTasks.filter((t) => !t.due || t.due <= next7).slice(0, 3);
  const activeTeam = useMemo(() => s.team.filter((p) => p.status !== 'off'), [s.team]);
  const projects = useMemo(
    () => Object.values(s.groups).filter((g) => g.kind === 'project' && !g.closed),
    [s.groups],
  );
  const generalGroup = useMemo(
    () => Object.values(s.groups).find((g) => g.auto === 'all') || Object.values(s.groups).find((g) => g.kind === 'team'),
    [s.groups],
  );
  const anns = s.hq?.announcements || [];
  const urgents = anns.filter((a) => a.kind === 'urgent');
  const notices = anns.filter((a) => a.kind !== 'urgent');
  const pendingReqs = s.admin ? (s.accessRequests || []) : [];

  const postAnn = async (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    const out = await s.saveAnnouncement(null, { kind, title: title.trim(), body: body.trim() });
    setBusy(false);
    if (out) { setTitle(''); setBody(''); setPosting(false); s.say('Posted to Vernacular HQ'); }
  };

  const resolveInline = async (req, approve) => {
    setResolving(req.id);
    const out = await s.resolveAccessRequest(req.id, approve);
    setResolving('');
    if (out) s.say(approve ? `Approved ${s.first(req.who)} for ${req.label}` : `Declined request from ${s.first(req.who)}`);
  };

  const pageCount = (sc) => (s.pages || []).filter((p) => !p.is_row && p.scope === sc).length;
  const catalog = catalogOf(s);

  const spaceTiles = catalog.map((sp, i) => {
    const num = String(i + 1).padStart(2, '0');
    if (sp.kind === 'projects') return { ...sp, num, count: projects.length, unit: 'active', go: () => nav.go({ v: 'projects' }) };
    if (sp.kind === 'all_tasks') return { ...sp, num, count: null, unit: '', go: () => nav.go({ v: 'tasks' }) };
    const docSc = sp.scope || sp.id;
    const cnt = sp.id === 'shared' ? pageCount('shared') + pageCount('private') : pageCount(docSc);
    const unit = sp.id === 'playbook' ? 'pages' : sp.id === 'meetings' ? 'notes' : sp.id === 'news' ? 'briefs' : sp.id === 'ideas' ? 'pitches' : sp.id === 'trends' ? 'signals' : sp.id === 'resources' ? 'guides' : 'docs';
    return { ...sp, num, count: cnt, unit, go: () => nav.go({ v: 'docs', scope: docSc }) };
  });

  const dateLabel = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' });
  const heading = (profile.welcome_title || DEFAULT_PROFILE.welcome_title).replace(/\.$/, '');
  const hqThreads = groupThreads(s.getInlineComments('hq', 'hq')).filter((t) => !t.resolved);
  const openHqThread = (th) => { setHqFocusAnchor(th.anchor); setHqCommentsOpen(true); };

  return (
    <div className="vt-screen">
      <div className="vt-canvas vhq-scroll">
        {/* ── 1. ARCHITECTURAL STUDIO ENTRANCE HERO ── */}
        <section className="vhq-stage">
          <div className="vhq-stage-in">
            <HighlightCommentLayer type="hq" target="hq" anchorPrefix="hq_about" className="vhq-stage-copy">
              <div className="vhq-live-bar">
                <span className="vhq-live-dot" aria-hidden="true" />
                <span>Lagos Studio · {dateLabel} · {nowClock} WAT</span>
              </div>
              <h2 className="vhq-display">
                <HighlightedText text={heading} threads={hqThreads} onSelect={openHqThread} /><em>.</em>
              </h2>
              <p className="vhq-lead"><HighlightedText text={profile.tagline || DEFAULT_PROFILE.tagline} threads={hqThreads} onSelect={openHqThread} /></p>
              <p className="vhq-sub-copy"><HighlightedText text={profile.welcome_body || DEFAULT_PROFILE.welcome_body} threads={hqThreads} onSelect={openHqThread} /></p>

              <div className="vhq-greet-row">
                <div className="vhq-greet-who">
                  <Av p={s.mine} size={34} status={false} />
                  <div>
                    <strong>{greeting()}, {s.first(s.me)}</strong>
                    <small>
                      {activeTeam.length > 0
                        ? `${activeTeam.length} ${activeTeam.length === 1 ? 'person' : 'people'} active in the studio right now`
                        : `${s.team.length} teammates in Vernacular Workspace`}
                    </small>
                  </div>
                  {activeTeam.filter((p) => p.e !== s.me).length > 0 && <Faces who={activeTeam.filter((p) => p.e !== s.me).slice(0, 4)} size={24} />}
                </div>
                <div className="vhq-stage-acts">
                  <button type="button" className="btn orange" onClick={() => setNewTask(true)}>
                    <Icon n="plus" /><span>New task</span>
                  </button>
                  <div className="ws-util-rail vhq-util-rail" role="toolbar" aria-label="HQ actions">
                    {(() => {
                      const openHqCom = groupThreads(s.getInlineComments('hq', 'hq')).filter((t) => !t.resolved).length;
                      return (
                        <button type="button" className="ws-u-btn" onClick={() => setHqCommentsOpen(true)}>
                          <Icon n="chat-teardrop-text" />
                          <span>Comments{openHqCom > 0 ? ` · ${openHqCom}` : ''}</span>
                        </button>
                      );
                    })()}
                    {s.admin && (
                      <button type="button" className="ws-u-btn" onClick={() => setAccessTab(pendingReqs.length ? 'requests' : 'team')}>
                        <Icon n="gear-six" />
                        <span>Manage access</span>
                        {pendingReqs.length > 0 && <em className="vhq-pill-n num">{pendingReqs.length}</em>}
                      </button>
                    )}
                    {s.admin && (
                      <button type="button" className="ws-u-btn" onClick={openEditHq}>
                        <Icon n="pencil-simple" /><span>Edit HQ</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </HighlightCommentLayer>

            {/* Sculptural Vernacular Architectural Studio Panel (pure brand geometry + live studio roster) */}
            <aside className="vhq-sculpt ws-sheen" onPointerMove={trackSheen} aria-label="Studio pulse">
              <svg className="vhq-sculpt-steps" viewBox="0 0 180 144" aria-hidden="true">
                <rect x="0" y="108" width="30" height="36" fill="#23221F" />
                <rect x="30" y="72" width="36" height="36" fill="#2B2A26" />
                <rect x="66" y="36" width="72" height="36" fill="#35342F" />
                <rect x="138" y="0" width="42" height="36" fill="#F75115" />
              </svg>
              <div className="vhq-sculpt-top">
                <span className="vhq-sculpt-k">On the floor today</span>
                <strong className="num">{activeTeam.length} / {s.team.length} in</strong>
              </div>
              <div className="vhq-sculpt-roster">
                {(activeTeam.length > 0 ? activeTeam : s.team).slice(0, 6).map((p) => (
                  <button key={p.e} type="button" className="vhq-sculpt-p" onClick={() => nav.person(p.e)}>
                    <Av p={p} size={28} />
                    <span className="trunc">{s.first(p.e)}</span>
                  </button>
                ))}
              </div>
              <div className="vhq-sculpt-nums">
                <div>
                  <strong className="num">{myTasks.length}</strong>
                  <span>On your desk</span>
                </div>
                <div>
                  <strong className="num">{s.spaces.length}/{catalog.length}</strong>
                  <span>Spaces open</span>
                </div>
                <div>
                  <strong className="num">{s.waiting.length}</strong>
                  <span>In Activity</span>
                </div>
              </div>
            </aside>
          </div>
        </section>

        {/* Admin Inline HQ Intro Editor */}
        {editingHq && s.admin && (
          <section className="vhq-band vhq-band-warm">
            <div className="vhq-container">
              <form className="vhq-edit-form" onSubmit={saveHq}>
                <header className="vhq-sec-h">
                  <h3>Edit Vernacular HQ entrance</h3>
                </header>
                <div className="vhq-edit-row">
                  <label>
                    <span>Entrance headline</span>
                    <input className="inp" maxLength={120} value={hqForm.welcome_title} onChange={(e) => setHqForm((f) => ({ ...f, welcome_title: e.target.value }))} required />
                  </label>
                  <label>
                    <span>Studio statement</span>
                    <input className="inp" maxLength={140} value={hqForm.tagline} onChange={(e) => setHqForm((f) => ({ ...f, tagline: e.target.value }))} />
                  </label>
                </div>
                <label>
                  <span>About Vernacular</span>
                  <textarea className="vt-notes" rows={3} maxLength={4000} value={hqForm.welcome_body} onChange={(e) => setHqForm((f) => ({ ...f, welcome_body: e.target.value }))} />
                </label>
                <div className="vhq-edit-row">
                  <label>
                    <span>Contact email</span>
                    <input className="inp" maxLength={120} value={hqForm.contact_email} onChange={(e) => setHqForm((f) => ({ ...f, contact_email: e.target.value }))} />
                  </label>
                  <label>
                    <span>Phone / WhatsApp</span>
                    <input className="inp" maxLength={60} placeholder="+234…" value={hqForm.contact_phone} onChange={(e) => setHqForm((f) => ({ ...f, contact_phone: e.target.value }))} />
                  </label>
                </div>
                <label>
                  <span>Studio address</span>
                  <input className="inp" maxLength={200} value={hqForm.contact_address} onChange={(e) => setHqForm((f) => ({ ...f, contact_address: e.target.value }))} />
                </label>
                <div className="vt-flow-acts">
                  <button type="button" className="btn" onClick={() => setEditingHq(false)}>Cancel</button>
                  <button type="submit" className="btn dark" disabled={busy}>{busy ? 'Saving…' : 'Save entrance'}</button>
                </div>
              </form>
            </div>
          </section>
        )}

        {/* ── 2. FIND · MAKE · MOVE — OFFICIAL VERNACULAR PILLARS (highlight any text to comment) ── */}
        <section className="vhq-manifesto" aria-label="How Vernacular works">
          <HighlightCommentLayer type="hq" target="hq" anchorPrefix="hq_manifesto" className="vhq-container vhq-fmm">
            <article className="vhq-pillar">
              <div className="vhq-pillar-art"><WsIllo name="magnifier" accent="#FDC319" size={56} /></div>
              <div className="vhq-pillar-t">
                <div className="vhq-pillar-h">
                  <span className="vhq-num">01 · Brand &amp; Design</span>
                  <InlineCommentPopover type="hq" target="hq" anchor="hq_find" kind="section" quote="Find it. — Brand & Design" label="Find it" />
                </div>
                <h3>Find it.</h3>
                <p><HighlightedText text="We listen to your audience and understand what matters to them, then find the right words and visuals to make your brand resonate." threads={hqThreads} onSelect={openHqThread} /></p>
                <small className="vhq-pillar-svcs">Brand Strategy · Verbal Identity · Visual Identity · Campaign &amp; Collateral</small>
              </div>
            </article>
            <article className="vhq-pillar">
              <div className="vhq-pillar-art"><WsIllo name="camera" accent="#10D1EB" size={56} /></div>
              <div className="vhq-pillar-t">
                <div className="vhq-pillar-h">
                  <span className="vhq-num">02 · Studio</span>
                  <InlineCommentPopover type="hq" target="hq" anchor="hq_make" kind="section" quote="Make it. — Studio" label="Make it" />
                </div>
                <h3>Make it.</h3>
                <p><HighlightedText text="We turn the language into content people actually want to watch and share, not just another ad to scroll past." threads={hqThreads} onSelect={openHqThread} /></p>
                <small className="vhq-pillar-svcs">Brand Films · Always-on Content · Photography · Motion · Digital · Podcasts · BTS</small>
              </div>
            </article>
            <article className="vhq-pillar">
              <div className="vhq-pillar-art"><WsIllo name="megaphone" accent="#F75115" size={56} /></div>
              <div className="vhq-pillar-t">
                <div className="vhq-pillar-h">
                  <span className="vhq-num">03 · Marketing</span>
                  <InlineCommentPopover type="hq" target="hq" anchor="hq_move" kind="section" quote="Move it. — Marketing" label="Move it" />
                </div>
                <h3>Move it.</h3>
                <p><HighlightedText text="We put it right back into the hands of the communities that inspired it through creators and channels they already trust." threads={hqThreads} onSelect={openHqThread} /></p>
                <small className="vhq-pillar-svcs">Chorus · VAN · Dialect · Cosign · Landmark · Experiential</small>
              </div>
            </article>
          </HighlightCommentLayer>
        </section>

        {/* ── 3. MAIN ARCHITECTURAL FLOOR ── */}
        <div className="vhq-floor">
          <div className="vhq-container vhq-stack">
            {/* Admin Pending Access Requests Strip */}
            {s.admin && pendingReqs.length > 0 && (
              <section className="vhq-req-strip" aria-label="Pending access requests">
                <div className="vhq-req-strip-h">
                  <span className="vhq-req-tag"><i aria-hidden="true" />Access requests <em className="num">{pendingReqs.length}</em></span>
                  <button type="button" className="vt-ctl" onClick={() => setAccessTab('team')}>Manage all permissions →</button>
                </div>
                <div className="vhq-req-rows">
                  {pendingReqs.map((r) => (
                    <div key={r.id} className="vhq-req-bar">
                      <Av p={s.person(r.who)} size={26} status={false} />
                      <div className="vhq-req-bar-t">
                        <strong>{s.person(r.who).name}</strong> requested access to <b>{r.label}</b>
                        {r.note && <span className="vhq-req-bar-note">“{r.note}”</span>}
                      </div>
                      <div className="vhq-req-bar-acts">
                        <button type="button" className="btn dark" disabled={resolving === r.id} onClick={() => resolveInline(r, true)}>Approve</button>
                        <button type="button" className="btn" disabled={resolving === r.id} onClick={() => resolveInline(r, false)}>Decline</button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Urgent Today Banner */}
            {urgents.map((u) => (
              <div key={u.id} className="vhq-urgent">
                <div className="vhq-urgent-tag"><i aria-hidden="true" />Urgent today</div>
                <div className="vhq-urgent-b">
                  <strong>{u.title}</strong>
                  {u.body && <p>{u.body}</p>}
                </div>
                {(s.manager || s.admin) && (
                  <button type="button" className="vt-com-del" aria-label="Dismiss urgent notice" onClick={() => s.deleteAnnouncement(u.id)}>
                    <Icon n="x" />
                  </button>
                )}
              </div>
            ))}

            {/* ── ALWAYS-OPEN EVERYDAY DOORS: MY OFFICE & GENERAL CHAT ── */}
            <section className="vhq-doors-sec">
              <header className="vhq-sec-head">
                <div>
                  <span className="vhq-kicker">Always open to every teammate</span>
                  <h3>Your everyday doors</h3>
                </div>
              </header>
              <div className="vhq-doors">
                {/* Door 1: Personal Office */}
                <div className="vhq-door vhq-door-office ws-sheen" onPointerMove={trackSheen}>
                  <div className="vhq-door-top">
                    <div className="vhq-door-head">
                      <span className="vhq-door-tag">Personal Desk</span>
                      <h4>My Office</h4>
                      <p>Everything tagged to you across Vernacular — strictly private to your own desk.</p>
                    </div>
                    <div className="vhq-door-art"><WsIllo name="clipboard" accent="#F75115" size={76} /></div>
                  </div>
                  <div className="vhq-door-preview">
                    {nextUp.length > 0 ? nextUp.map((t) => {
                      const late = !!t.due && t.due < today;
                      return (
                        <button key={t.id} type="button" className="vhq-mini-task" onClick={() => onOpenTask(t.id)}>
                          <StatusMark status={t.status} size={7} />
                          <span className="trunc">{t.title}</span>
                          {t.due && <small className={cx('num', late && 'late')}>{formatDue(t.due, t.due_time)}</small>}
                        </button>
                      );
                    }) : (
                      <p className="vhq-door-calm">Your desk is clear — nothing overdue or due this week.</p>
                    )}
                  </div>
                  <div className="vhq-door-foot">
                    <span className="num">{myTasks.length} open {myTasks.length === 1 ? 'task' : 'tasks'}</span>
                    <button type="button" className="btn dark" onClick={() => nav.go({ v: 'office' })}>
                      <span>Open My Office</span><Icon n="caret-right" />
                    </button>
                  </div>
                </div>

                {/* Door 2: General Chat */}
                <div className="vhq-door vhq-door-chat ws-sheen" onPointerMove={trackSheen}>
                  <div className="vhq-door-top">
                    <div className="vhq-door-head">
                      <span className="vhq-door-tag">Studio Floor</span>
                      <h4>General Chat</h4>
                      <p>Company-wide updates, quick check-ins, direct messages, and live Hollers with the team.</p>
                    </div>
                    <div className="vhq-door-art"><WsIllo name="chat" accent="#F75115" size={76} /></div>
                  </div>
                  <div className="vhq-door-chat-meta">
                    <div className="vhq-chat-stat">
                      <strong className="num">{activeTeam.length}</strong>
                      <span>teammates in right now</span>
                    </div>
                    <div className="vhq-chat-stat">
                      <strong className="num">{s.waiting.length}</strong>
                      <span>waiting in Activity</span>
                    </div>
                  </div>
                  <div className="vhq-door-foot">
                    <button type="button" className="vhq-ghost-link" onClick={() => nav.go({ v: 'act' })}>
                      View Activity →
                    </button>
                    <button type="button" className="btn orange" onClick={() => (generalGroup ? nav.go({ g: generalGroup.id }) : nav.go({ v: 'act' }))}>
                      <span>Enter General Chat</span><Icon n="caret-right" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Architectural Goal Tracker Strip */}
              <div className="vgl-hq-bar">
                <div className="vgl-hq-bar-l">
                  <span className="vgl-hq-ic" aria-hidden="true"><Icon n="target" /></span>
                  <div>
                    <strong>Vernacular 2027 · Goal Tracker</strong>
                    <p>Track CEO &amp; upline targets alongside your 100% private personal goals.</p>
                  </div>
                </div>
                <div className="vgl-hq-bar-r">
                  <span className="vgl-hq-stat num">
                    <b>{s.myActiveGoals.length}</b> active {s.myActiveGoals.length === 1 ? 'goal' : 'goals'}
                  </span>
                  <button type="button" className="btn dark" onClick={() => nav.go({ v: 'goals' })}>
                    <span>Open Goal Tracker</span><Icon n="caret-right" />
                  </button>
                </div>
              </div>
            </section>

            {/* ── ACCESS-CONTROLLED STUDIO SPACES GALLERY ── */}
            <section className="vhq-wing">
              <header className="vhq-sec-head">
                <div>
                  <span className="vhq-kicker">Permission-based access</span>
                  <h3>Studio Spaces</h3>
                  <p>Spaces stay locked until an admin grants you access. Click any locked space to request entry.</p>
                </div>
                {s.admin && (
                  <div className="vsp-hq-acts">
                    <button type="button" className="btn orange" onClick={() => setNewSpaceOpen(true)}>
                      <Icon n="plus" /><span>New space</span>
                    </button>
                    <button type="button" className="btn" onClick={() => setAccessTab('spaces')}>
                      <Icon n="gear-six" /><span>Manage spaces &amp; access</span>
                    </button>
                  </div>
                )}
              </header>

              <div className="vhq-gallery">
                {spaceTiles.map((sp) => {
                  const unlocked = s.hasSpace(sp.id);
                  const pending = !unlocked && s.pendingRequest('space', sp.id);
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      className={cx('vhq-tile ws-sheen', !unlocked && 'locked')}
                      style={{ '--tile-ac': unlocked ? sp.accent : '#CFCBC0' }}
                      onPointerMove={trackSheen}
                      onClick={sp.go}
                    >
                      <div className="vhq-tile-top">
                        <span className="vhq-tile-num num">{sp.num}</span>
                        {unlocked ? (
                          <span className="vhq-tile-open">
                            {sp.count !== null && sp.count > 0 ? <em className="num">{sp.count} {sp.unit}</em> : <em>Open</em>}
                            <Icon n="caret-right" />
                          </span>
                        ) : pending ? (
                          <span className="vhq-tile-state pending">Requested</span>
                        ) : (
                          <span className="vhq-tile-state"><Icon n="lock-simple" /><span>Request access</span></span>
                        )}
                      </div>
                      <strong>{sp.label}</strong>
                      <p>{sp.desc}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* ── ANNOUNCEMENTS & STUDIO CONTACT ── */}
            <section className="vhq-bottom-band">
              <div className="vhq-ann-col">
                <header className="vhq-sec-h">
                  <h3>Studio Announcements</h3>
                  {(s.manager || s.admin) && !posting && (
                    <button type="button" className="vt-ctl pick" onClick={() => setPosting(true)}>
                      <Icon n="plus" /><span>Post update</span>
                    </button>
                  )}
                </header>

                {posting && (
                  <form className="vhq-post" onSubmit={postAnn}>
                    <div className="vhq-post-top">
                      <button type="button" className={cx('vt-tag-tog', kind === 'announcement' && 'on')} onClick={() => setKind('announcement')}>Announcement</button>
                      <button type="button" className={cx('vt-tag-tog', kind === 'urgent' && 'on')} onClick={() => setKind('urgent')}>Urgent today</button>
                    </div>
                    <input className="vt-modal-title sm" autoFocus maxLength={200} placeholder="Headline…" value={title} onChange={(e) => setTitle(e.target.value)} required />
                    <textarea className="vt-notes" rows={2} maxLength={2000} placeholder="Optional details for the team…" value={body} onChange={(e) => setBody(e.target.value)} />
                    <div className="vt-flow-acts">
                      <button type="button" className="btn" onClick={() => setPosting(false)}>Cancel</button>
                      <button className="btn dark" disabled={!title.trim() || busy}>{busy ? 'Posting…' : 'Publish to HQ'}</button>
                    </div>
                  </form>
                )}

                {notices.length > 0 ? (
                  <div className="vhq-anns">
                    {notices.map((a) => (
                      <article key={a.id} className="vhq-ann">
                        <Av p={s.person(a.by)} size={26} status={false} />
                        <div className="vhq-ann-b">
                          <strong>{a.title}</strong>
                          {a.body && <p>{a.body}</p>}
                          <small>{s.first(a.by)} · {dayName(a.at)}</small>
                        </div>
                        {(s.manager || s.admin) && (
                          <button type="button" className="vt-com-del" aria-label="Remove announcement" onClick={() => s.deleteAnnouncement(a.id)}>
                            <Icon n="x" />
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                ) : !posting && (
                  <p className="vhq-quiet">Quiet day on the board — no active announcements yet.</p>
                )}
              </div>

              <aside className="vhq-contact-panel">
                <span className="vhq-kicker">Vernacular Studio</span>
                <h4>Contact &amp; Desk</h4>
                <dl className="vhq-contact-dl">
                  {profile.contact_email && <><dt>Email</dt><dd>{profile.contact_email}</dd></>}
                  {profile.contact_phone && <><dt>WhatsApp</dt><dd>{profile.contact_phone}</dd></>}
                  {profile.contact_address && <><dt>Studio</dt><dd>{profile.contact_address}</dd></>}
                </dl>
              </aside>
            </section>
          </div>
        </div>
      </div>

      {newTask && <NewTaskDialog initial={{ who: [s.me] }} onClose={() => setNewTask(false)} onCreated={(t) => onOpenTask(t.id)} />}
      {hqCommentsOpen && <InlineCommentsDrawer type="hq" target="hq" title="Vernacular HQ · Comments" focusAnchor={hqFocusAnchor} onClose={() => { setHqCommentsOpen(false); setHqFocusAnchor(null); }} />}
      {newSpaceOpen && s.admin && <NewSpaceDialog onClose={() => setNewSpaceOpen(false)} />}
      {accessTab && s.admin && <SpaceAccessPeek initialTab={accessTab} onNewSpace={() => setNewSpaceOpen(true)} onClose={() => setAccessTab(null)} />}
    </div>
  );
}

// ── Recursive Expandable Page Tree Node ──
function PageTreeNode({ page, allPages, activeId, depth = 0, onSelect, onAddChild }) {
  const [open, setOpen] = useState(true);
  const kids = allPages.filter((x) => x.p === page.id);
  const isOn = activeId === page.id;

  return (
    <div className="vp-tnode">
      <div className={cx('vp-trow', isOn && 'on')} style={{ '--d': depth }}>
        {kids.length > 0 ? (
          <button type="button" className={cx('vp-texp', open && 'open')} aria-label="Toggle subpages" onClick={() => setOpen(!open)}>
            <Icon n="caret-right" />
          </button>
        ) : <span className="vp-texp-sp" />}
        <button type="button" className="vp-tbtn" onClick={() => onSelect(page.id)}>
          <Icon n={page.kind === 'database' ? 'table' : 'file-text'} />
          <span className="trunc">{page.title}</span>
        </button>
        <button type="button" className="vp-tadd" title="Add nested subpage" aria-label={`Add subpage in ${page.title}`} onClick={() => onAddChild(page)}>
          <Icon n="plus" />
        </button>
      </div>
      {open && kids.map((k) => (
        <PageTreeNode key={k.id} page={k} allPages={allPages} activeId={activeId} depth={depth + 1} onSelect={onSelect} onAddChild={onAddChild} />
      ))}
    </div>
  );
}

const DOC_TREE_KEY = 'vws-doc-tree';
const readDocTree = () => { try { return localStorage.getItem(DOC_TREE_KEY) !== '0'; } catch { return true; } };

// ── PLAYBOOK, MEETING NOTES, DAILY NEWS, HR & LEGAL, IDEAS, TRENDS, RESOURCES & SHARED DOCS HUB (v = 'docs') ──
export function DocsHub({ scope: initScope, pageId, onNav, onOpenTask }) {
  const s = useStore();
  const [scope, setScope] = useState(initScope || 'playbook');
  const [q, setQ] = useState('');
  const [treeOpen, setTreeOpen] = useState(readDocTree);
  const toggleTree = () => setTreeOpen((v) => {
    const next = !v;
    try { localStorage.setItem(DOC_TREE_KEY, next ? '1' : '0'); } catch { /* private */ }
    return next;
  });

  useEffect(() => { if (s.pages === null) s.loadPages(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (initScope && initScope !== scope) setScope(initScope); }, [initScope]); // eslint-disable-line react-hooks/exhaustive-deps

  const allPages = useMemo(() => (s.pages || []).filter((p) => !p.is_row), [s.pages]);
  const docScopes = useMemo(() => docScopesOf(s), [s.spaceCatalog]);
  const curScope = docScopes.find((x) => x.id === scope) || docScopes[0] || DOC_SCOPES[0];
  const hasCurAccess = !curScope.space || s.hasSpace(curScope.space);

  const scopePages = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return allPages.filter((p) => {
      if (p.scope !== scope) return false;
      if (ql && !p.title.toLowerCase().includes(ql)) return false;
      return true;
    });
  }, [allPages, scope, q]);

  const roots = scopePages.filter((p) => !p.p || !scopePages.some((x) => x.id === p.p));

  const createInScope = async (targetScope = scope, parent = null, kind = 'page') => {
    const sc = docScopes.find((x) => x.id === targetScope);
    if (sc?.space && !s.hasSpace(sc.space)) {
      setScope(targetScope);
      onNav({ v: 'docs', scope: targetScope });
      return;
    }
    const today = iso();
    const created = await s.savePage(null, {
      scope: targetScope,
      kind,
      ...(parent && { p: parent.id, g: parent.g || null }),
      title: kind === 'database' ? 'Untitled database' : targetScope === 'meeting' ? `Meeting · ${shortDate(today)}` : 'Untitled',
      ...(kind === 'page' && targetScope === 'meeting' && { mdate: today, att: [s.me] }),
    });
    if (created) onNav({ v: 'docs', scope: targetScope, pg: created.id });
  };

  return (
    <div className={cx('vt-screen vp-hub', !treeOpen && 'tree-closed')}>
      {treeOpen && (
        <aside className="vp-tree" aria-label="Pages navigation">
          <div className="vp-tree-search">
            <Icon n="magnifying-glass" />
            <input value={q} placeholder="Find page…" aria-label="Find page" onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" aria-label="Clear" onClick={() => setQ('')}><Icon n="x" /></button>}
            <button type="button" className="vp-tree-hide" title="Hide pages sidebar" aria-label="Hide pages sidebar" onClick={toggleTree}>
              <Icon n="caret-left" />
            </button>
          </div>

          <div className="vp-tree-secs">
            {docScopes.map((sc) => {
              const allowed = !sc.space || s.hasSpace(sc.space);
              const list = allowed ? allPages.filter((p) => p.scope === sc.id) : [];
              const scRoots = list.filter((p) => !p.p || !list.some((x) => x.id === p.p));
              const activeScope = scope === sc.id;
              return (
                <div key={sc.id} className="vp-tsec">
                  <div className={cx('vp-tsec-h', activeScope && 'on', !allowed && 'locked')}>
                    <button type="button" className="vp-tsec-btn" onClick={() => { setScope(sc.id); onNav({ v: 'docs', scope: sc.id }); }}>
                      {!allowed && <Icon n="lock-simple" className="vp-lock-sm" />}
                      <span className="trunc">{sc.label}</span>
                      {allowed && list.length > 0 && <em className="num">{list.length}</em>}
                    </button>
                    {allowed && (
                      <button type="button" className="vp-tadd show" title={`New ${sc.label} page`} aria-label={`New ${sc.label} page`} onClick={() => createInScope(sc.id)}>
                        <Icon n="plus" />
                      </button>
                    )}
                  </div>
                  {allowed && activeScope && scRoots.map((p) => (
                    <PageTreeNode
                      key={p.id}
                      page={p}
                      allPages={list}
                      activeId={pageId}
                      onSelect={(id) => onNav({ v: 'docs', scope: sc.id, pg: id })}
                      onAddChild={(parent) => createInScope(sc.id, parent)}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </aside>
      )}

      <div className="vp-main">
        {!hasCurAccess ? (
          <LockedSpace spaceId={curScope.space} title={curScope.label} desc={curScope.desc} />
        ) : pageId ? (
          <PageEditor
            key={pageId}
            pageId={pageId}
            treeOpen={treeOpen}
            onToggleTree={toggleTree}
            onOpenPage={(id) => onNav({ v: 'docs', scope, pg: id })}
            onOpenTask={onOpenTask}
            onDeleted={(parentId) => onNav({ v: 'docs', scope, ...(parentId ? { pg: parentId } : {}) })}
          />
        ) : (
          <div className="vt-screen">
            <div className="vt-vbar">
              <div className="vp-scope-bar">
                {!treeOpen && (
                  <button type="button" className="vp-tree-tog" title="Show pages sidebar" aria-label="Show pages sidebar" onClick={toggleTree}>
                    <Icon n="caret-right" /><span>Pages</span>
                  </button>
                )}
                <strong className="vp-tab-title">{curScope.label} <em className="num">{roots.length}</em></strong>
                <span className="trunc vp-scope-desc">{curScope.desc}</span>
              </div>
              <div className="vt-ctls">
                <button type="button" className="vt-ctl pick" onClick={() => createInScope(scope, null, 'database')}>
                  <Icon n="table" /><span>New database</span>
                </button>
                <button type="button" className="btn orange vt-sm-cta" onClick={() => createInScope(scope)}>
                  <Icon n="plus" /><span>New {scope === 'meeting' ? 'meeting note' : 'page'}</span>
                </button>
              </div>
            </div>

            <div className="vt-canvas">
              {roots.length > 0 ? (
                <div
                  className="vt-sheet"
                  style={{ '--vt-cols': scope === 'meeting' ? 'minmax(240px,1.4fr) 124px 156px 156px 128px' : 'minmax(260px,1.5fr) 100px 150px 140px', minWidth: '740px' }}
                  role="table"
                  aria-label={`${curScope.label} pages`}
                >
                  <div className="vt-thead" role="row">
                    <div className="vt-th">{scope === 'meeting' ? 'Meeting' : 'Page'}</div>
                    {scope === 'meeting' ? (
                      <>
                        <div className="vt-th">Date</div>
                        <div className="vt-th">Project</div>
                        <div className="vt-th">Attendees</div>
                        <div className="vt-th">Updated</div>
                      </>
                    ) : (
                      <>
                        <div className="vt-th">Subpages</div>
                        <div className="vt-th">Author</div>
                        <div className="vt-th">Updated</div>
                      </>
                    )}
                  </div>
                  <div className="vt-tbody">
                    {roots.map((p) => (
                      <div key={p.id} className="vt-row" role="row" onClick={() => onNav({ v: 'docs', scope, pg: p.id })}>
                        <div className="vt-c vt-c-task" role="cell">
                          <Icon n={p.kind === 'database' ? 'table' : 'file-text'} className="vp-row-ic" />
                          <div className="vt-title-wrap">
                            <span className="vt-title trunc">{p.title}</span>
                            {p.kind === 'database' && <span className="vdb-sub-tag">DATABASE</span>}
                            {p.pin && <span className="vt-dtag">PINNED</span>}
                            {p.coms > 0 && <span className="vt-chip num"><Icon n="chat-teardrop-text" />{p.coms}</span>}
                          </div>
                          <button type="button" className="vt-open-cue">Open</button>
                        </div>
                        {scope === 'meeting' ? (
                          <>
                            <div className="vt-c num" role="cell"><span className="vt-muted-cell">{p.mdate ? shortDate(p.mdate) : '—'}</span></div>
                            <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{p.g && s.groups[p.g] ? s.groups[p.g].name : 'General'}</span></div>
                            <div className="vt-c" role="cell">{p.att?.length > 0 ? <Faces who={p.att.slice(0, 3).map((e) => s.person(e))} size={20} /> : <span className="vt-muted-cell">—</span>}</div>
                            <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{dayName(p.upd || p.at)}</span></div>
                          </>
                        ) : (
                          <>
                            <div className="vt-c num" role="cell"><span className="vt-muted-cell">{p.subs || 0}</span></div>
                            <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{s.first(p.by)}</span></div>
                            <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{dayName(p.upd || p.at)}</span></div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyTasks
                  title={`No pages in ${curScope.label} yet`}
                  text={`${curScope.desc}. Click “New ${scope === 'meeting' ? 'meeting note' : 'page'}” to create your first collaborative page.`}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Multi-Format Doc Helpers, Upload & Link Modals, and Inline Asset Previewer ──
function docIconOf(p) {
  if (p.kind === 'database') return 'table';
  if (p.kind === 'file') return KIND_ICON[p.props?.file?.kind] || 'file-text';
  if (p.kind === 'link') {
    const ext = (p.props?.link?.ext || '').toLowerCase();
    if (ext.includes('google')) return 'google-drive-logo';
    return KIND_ICON[p.props?.link?.kind] || 'link';
  }
  return 'file-text';
}

function docFormatLabel(p) {
  if (p.kind === 'database') return 'Database';
  if (p.kind === 'file') {
    const f = p.props?.file;
    if (!f) return 'File';
    return [KIND[f.kind] || 'File', f.size ? size(f.size) : ''].filter(Boolean).join(' · ');
  }
  if (p.kind === 'link') return p.props?.link?.ext || 'Link';
  return 'Page';
}

function UploadDocDialog({ g, onClose, onCreated }) {
  const s = useStore();
  const [, redraw] = useReducer((x) => x + 1, 0);
  const alive = useRef(true);
  const itemsRef = useRef([]);
  const [err, setErr] = useState('');
  const [over, setOver] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const changed = () => alive.current && redraw();

  const takeFiles = (fileList) => {
    const incoming = [...(fileList || [])];
    const big = incoming.filter((f) => f.size > MAX_MB * 1048576);
    const ok = incoming.filter((f) => f.size && f.size <= MAX_MB * 1048576);
    const room = 10 - itemsRef.current.length;
    ok.slice(0, room).forEach((f) => {
      const entry = add(s.api, g.id, f, null, changed);
      entry.title = f.name;
      itemsRef.current.push(entry);
    });
    setErr(
      big.length
        ? `${big.length > 1 ? `${big.length} files are` : `“${big[0].name}” is`} over ${MAX_MB} MB. Attach it as a Google Drive link instead.`
        : ok.length > room ? 'You can upload up to 10 files at once.' : '',
    );
    redraw();
  };

  const pickFiles = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.onchange = () => takeFiles(inp.files);
    inp.click();
  };

  const dropItem = (x) => {
    x.drop();
    itemsRef.current = itemsRef.current.filter((y) => y !== x);
    redraw();
  };

  const cancelAll = () => {
    itemsRef.current.forEach((x) => x.drop());
    itemsRef.current = [];
    onClose();
  };

  const items = itemsRef.current;
  const uploading = items.some((x) => !x.done && !x.failed);
  const doneItems = items.filter((x) => x.done);

  const saveAll = async (e) => {
    e.preventDefault();
    if (!doneItems.length || uploading || saving) return;
    setSaving(true);
    let lastCreated = null;
    for (const x of doneItems) {
      const title = (x.title || x.file.name || 'Uploaded file').trim().slice(0, 200);
      const out = await s.savePage(null, {
        g: g.id,
        scope: 'project',
        kind: 'file',
        title,
        props: { file: { ...x.file, name: x.file.name } },
      });
      if (out) lastCreated = out;
    }
    setSaving(false);
    if (lastCreated) {
      itemsRef.current = [];
      s.say(doneItems.length === 1 ? `Uploaded ${lastCreated.title}` : `Uploaded ${doneItems.length} files`);
      onCreated(doneItems.length === 1 ? lastCreated : null);
    }
  };

  return (
    <Dialog className="vt-modal vdoc-modal" aria-label="Upload file to project" onClose={cancelAll}>
      <form onSubmit={saveAll}>
        <div className="vt-modal-body">
          <div className="vdoc-m-head">
            <div>
              <h3>Upload a document or file</h3>
              <p>PDFs, Word docs, spreadsheets, slide decks, images or videos (up to {MAX_MB} MB each).</p>
            </div>
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={cancelAll}><Icon n="x" /></button>
          </div>

          <div
            className={cx('vdoc-drop', over && 'over')}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); takeFiles(e.dataTransfer?.files); }}
            onClick={pickFiles}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickFiles(); } }}
          >
            <Icon n="file-text" />
            <strong>Drop files here, or click to browse</strong>
            <small>Files stay private to members of {g.name}</small>
          </div>

          {items.length > 0 && (
            <div className="vdoc-up-list">
              {items.map((x) => (
                <div key={x.id} className="vdoc-up-row">
                  <span className="vdoc-up-ic"><Icon n={KIND_ICON[x.file.kind] || 'file-text'} /></span>
                  <div className="vdoc-up-main">
                    <input
                      className="vdoc-up-title"
                      value={x.title}
                      maxLength={200}
                      aria-label="Document title"
                      onChange={(e) => { x.title = e.target.value; redraw(); }}
                    />
                    <small className={cx(x.failed && 'err')}>
                      {x.failed ? x.failed : x.done ? about(x.file) : `Uploading… ${Math.round(x.part * 100)}%`}
                    </small>
                    {!x.done && !x.failed && (
                      <div className="vdoc-prog"><i style={{ width: `${Math.max(8, Math.round(x.part * 100))}%` }} /></div>
                    )}
                  </div>
                  {x.failed && <button type="button" className="btn" onClick={x.retry}>Retry</button>}
                  <button type="button" className="vt-ic-btn" aria-label={`Remove ${x.file.name}`} onClick={() => dropItem(x)}><Icon n="x" /></button>
                </div>
              ))}
            </div>
          )}

          {err && <p className="err" role="alert">{err}</p>}
        </div>
        <footer>
          <button type="button" className="btn" onClick={cancelAll}>Cancel</button>
          <button className="btn orange" disabled={!doneItems.length || uploading || saving}>
            {saving ? 'Saving…' : uploading ? 'Uploading…' : doneItems.length > 1 ? `Add ${doneItems.length} files` : 'Add to project docs'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function AttachLinkDocDialog({ g, onClose, onCreated }) {
  const s = useStore();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const raw = url.trim();
    const base = linkCard(raw);
    if (!base) { setMeta(null); setLoading(false); return undefined; }
    const id = ++reqId.current;
    const t = setTimeout(() => {
      setLoading(true);
      s.api.preview?.(raw).then((m) => {
        if (reqId.current !== id) return;
        setLoading(false);
        setMeta(m || null);
      }).catch(() => {
        if (reqId.current !== id) return;
        setLoading(false);
        setMeta(null);
      });
    }, 240);
    return () => clearTimeout(t);
  }, [url, s.api]);

  const card = linkCard(url, title, meta);

  const submit = async (e) => {
    e.preventDefault();
    if (!card) { setErr('Paste a full link starting with https://'); return; }
    setSaving(true);
    const out = await s.savePage(null, {
      g: g.id,
      scope: 'project',
      kind: 'link',
      title: (title.trim() || card.name).slice(0, 200),
      props: { link: card, ...(note.trim() ? { note: note.trim() } : {}) },
    });
    setSaving(false);
    if (out) {
      s.say(`Attached ${out.title}`);
      onCreated(out);
    }
  };

  return (
    <Dialog className="vt-modal vdoc-modal" aria-label="Attach link to project" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="vt-modal-body">
          <div className="vdoc-m-head">
            <div>
              <h3>Attach a link</h3>
              <p>Google Docs, Sheets, Slides, Drive folders, Figma files, or any web URL.</p>
            </div>
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>

          <label className="sl">
            Link URL
            <input
              className="inp"
              autoFocus
              inputMode="url"
              autoComplete="off"
              placeholder="https://docs.google.com/document/d/…"
              value={url}
              onChange={(e) => { setUrl(e.target.value); setErr(''); }}
            />
          </label>

          {card && (
            <div className="vdoc-link-prev">
              <span className="vdoc-up-ic">
                {card.thumb ? <img src={card.thumb} alt="" /> : <Icon n={card.ext.includes('Google') ? 'google-drive-logo' : KIND_ICON[card.kind] || 'link'} />}
              </span>
              <div className="vdoc-up-main">
                <strong className="trunc">{loading ? 'Loading title & preview…' : card.name}</strong>
                <small className="trunc">
                  {loading ? `Checking ${card.ext}` : card.embed ? `${card.ext} · Inline preview ready` : card.ext}
                </small>
              </div>
            </div>
          )}

          <label className="sl">
            Document name <small>(optional — auto-fills from the link)</small>
            <input
              className="inp"
              maxLength={200}
              placeholder={card?.name || 'e.g. Campaign Media Plan'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label className="sl">
            Context note <small>(optional)</small>
            <textarea
              className="vt-notes"
              rows={2}
              maxLength={800}
              placeholder="What is this document for?"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          {err && <p className="err" role="alert">{err}</p>}
        </div>
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn orange" disabled={!card || loading || saving}>
            {saving ? 'Attaching…' : loading ? 'Loading…' : 'Attach to project docs'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function DocAssetView({ pageId, g, onDeleted }) {
  const s = useStore();
  const det = s.pageDetails[pageId];
  const p = det?.page || (s.pages || []).find((x) => x.id === pageId);
  const file = p?.props?.file || null;
  const link = p?.props?.link || null;
  const signedUrl = useLink(p?.kind === 'file' ? file?.path : null);
  const [title, setTitle] = useState(p?.title || '');
  const [note, setNote] = useState(p?.props?.note || '');
  const [comment, setComment] = useState('');
  const [busyCom, setBusyCom] = useState(false);

  useEffect(() => { s.loadPage(pageId); }, [pageId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (p) { setTitle(p.title || ''); setNote(p.props?.note || ''); }
  }, [p?.id, p?.title, p?.props?.note]);

  if (!p) return <p className="sysl" style={{ padding: 24 }}>Loading document…</p>;

  const isFile = p.kind === 'file';
  const embedUrl = !isFile && link ? (link.embed || googlePreviewUrl(link.url)) : null;
  const comments = det?.comments || [];

  const saveTitle = () => {
    const clean = title.trim();
    if (clean && clean !== p.title) s.savePage(p.id, { title: clean });
    else setTitle(p.title);
  };
  const saveNote = () => {
    if (note !== (p.props?.note || '')) s.savePage(p.id, { props: { ...(p.props || {}), note } });
  };
  const copyUrl = () => {
    const target = isFile ? window.location.href : link?.url;
    if (target) navigator.clipboard?.writeText(target).then(() => s.say(isFile ? 'Doc link copied' : 'URL copied'));
  };
  const removeDoc = async () => {
    const paths = isFile && file ? [file.path, file.thumb].filter(Boolean) : [];
    const ok = await s.deletePage(p.id);
    if (ok) {
      if (paths.length) s.api.remove(paths).catch(() => {});
      s.say('Removed from project docs');
      onDeleted?.();
    }
  };
  const postComment = async (e) => {
    e.preventDefault();
    if (!comment.trim() || busyCom) return;
    setBusyCom(true);
    const out = await s.commentPage(p.id, comment);
    setBusyCom(false);
    if (out) setComment('');
  };

  return (
    <div className="vdoc-asset">
      <div className="vdoc-asset-in">
        <header className="vdoc-asset-head">
          <div className="vdoc-asset-title">
            <span className="vdoc-asset-badge">
              <Icon n={docIconOf(p)} />
              <span>{docFormatLabel(p)}</span>
            </span>
            <input
              className="vdoc-title-inp"
              value={title}
              maxLength={200}
              disabled={!!g.closed}
              aria-label="Document title"
              onChange={(e) => setTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <p className="vdoc-asset-meta">
              Added by <strong>{s.person(p.by).name}</strong> · {dayName(p.at)}
              {!isFile && link?.url && <> · <span className="trunc">{link.url.replace(/^https?:\/\/(www\.)?/, '')}</span></>}
            </p>
          </div>

          <div className="vdoc-asset-acts">
            {isFile && file ? (
              <>
                {file.kind === 'pdf' && (
                  <button type="button" className="btn" onClick={() => openFile(s, file, false)}>
                    <Icon n="arrow-square-out" /><span>Open tab</span>
                  </button>
                )}
                <button type="button" className="btn orange" onClick={() => openFile(s, file, true)}>
                  <Icon n="download-simple" /><span>Download</span>
                </button>
              </>
            ) : link?.url ? (
              <>
                <button type="button" className="btn" onClick={copyUrl}><Icon n="link" /><span>Copy link</span></button>
                <a className="btn orange" href={link.url} target="_blank" rel="noopener noreferrer">
                  <Icon n="arrow-square-out" /><span>Open link</span>
                </a>
              </>
            ) : null}
            {!g.closed && (
              <HoldButton className="btn vdoc-del-btn" label="Delete" onConfirm={removeDoc} />
            )}
          </div>
        </header>

        {/* Rich Inline Preview Stage */}
        <div className="vdoc-stage">
          {isFile && file ? (
            file.kind === 'image' ? (
              signedUrl ? <img className="vdoc-img" src={signedUrl} alt={p.title} /> : <p className="vdoc-wait">Loading preview…</p>
            ) : file.kind === 'pdf' ? (
              signedUrl ? <iframe className="vdoc-frame" src={signedUrl} title={p.title} /> : <p className="vdoc-wait">Loading PDF preview…</p>
            ) : file.kind === 'video' ? (
              signedUrl ? <video className="vdoc-vid" src={signedUrl} controls playsInline /> : <p className="vdoc-wait">Loading video…</p>
            ) : file.kind === 'audio' ? (
              signedUrl ? <div className="vdoc-card-fallback"><Icon n="music-notes" /><strong>{file.name}</strong><audio controls src={signedUrl} style={{ width: '100%', maxWidth: 420 }} /></div> : <p className="vdoc-wait">Loading audio…</p>
            ) : (
              <div className="vdoc-card-fallback">
                <span className="vdoc-fb-ic"><Icon n={KIND_ICON[file.kind] || 'file-text'} /></span>
                <strong>{file.name}</strong>
                <p>{about(file)} · Click download to open this file on your device.</p>
                <button type="button" className="btn dark" onClick={() => openFile(s, file, true)}>
                  <Icon n="download-simple" /><span>Download {file.name}</span>
                </button>
              </div>
            )
          ) : embedUrl ? (
            <iframe className="vdoc-frame" src={embedUrl} title={p.title} allow="fullscreen" />
          ) : (
            <div className="vdoc-card-fallback">
              {link?.thumb ? <img className="vdoc-fb-thumb" src={link.thumb} alt="" /> : <span className="vdoc-fb-ic"><Icon n={docIconOf(p)} /></span>}
              <strong>{link?.name || p.title}</strong>
              <p>{link?.ext || 'External link'} · Opens directly in a new tab.</p>
              {link?.url && (
                <a className="btn dark" href={link.url} target="_blank" rel="noopener noreferrer">
                  <Icon n="arrow-square-out" /><span>Open in {link.ext || 'browser'}</span>
                </a>
              )}
            </div>
          )}
        </div>

        {/* Context Note */}
        <section className="vdoc-sec">
          <h4>Notes</h4>
          <textarea
            className="vt-notes"
            rows={2}
            disabled={!!g.closed}
            placeholder="Add context, version notes, or key takeaways for the team…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={saveNote}
          />
        </section>

        {/* Team Comments */}
        <section className="vdoc-sec">
          <h4>Comments {comments.length > 0 && <span className="num">{comments.length}</span>}</h4>
          {comments.length > 0 && (
            <div className="vp-coms">
              {comments.map((c) => (
                <div key={c.id} className="vp-com">
                  <Av p={s.person(c.u)} size={24} status={false} />
                  <div>
                    <div className="vp-com-h">
                      <strong>{s.person(c.u).name}</strong>
                      <small>{dayName(c.at)}</small>
                      {c.u === s.me && (
                        <button type="button" className="vt-com-del" aria-label="Delete comment" onClick={() => s.deletePageComment(p.id, c.id)}><Icon n="x" /></button>
                      )}
                    </div>
                    <p><Rich x={c.x} /></p>
                  </div>
                </div>
              ))}
            </div>
          )}
          {!g.closed && (
            <MentionInput
              value={comment}
              onChange={setComment}
              onSubmit={postComment}
              placeholder="Comment on this document or @mention someone…"
              submitLabel="Send"
              busy={busyCom}
            />
          )}
        </section>
      </div>
    </div>
  );
}

// ── Embedded Project Docs / Meetings Tab inside any Project Page ──
export function ProjectPagesTab({ g, mode = 'project', pageId, onOpenPage, onOpenTask }) {
  const s = useStore();
  const [addOpen, setAddOpen] = useState(false);
  const [modal, setModal] = useState(null); // 'upload' | 'link' | null
  const [fmt, setFmt] = useState('all'); // all | page | file | link | database
  useEffect(() => { if (s.pages === null) s.loadPages(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const isMtg = mode === 'meeting';
  const list = useMemo(
    () => (s.pages || []).filter((p) => !p.is_row && p.g === g.id && (isMtg ? p.scope === 'meeting' : p.scope !== 'meeting')),
    [s.pages, g.id, isMtg],
  );
  const roots = list.filter((p) => !p.p || !list.some((x) => x.id === p.p));
  const shown = useMemo(() => (isMtg || fmt === 'all' ? roots : roots.filter((p) => p.kind === fmt)), [roots, isMtg, fmt]);

  const create = async (kind = 'page') => {
    setAddOpen(false);
    const today = iso();
    const created = await s.savePage(null, {
      g: g.id,
      scope: isMtg ? 'meeting' : 'project',
      kind,
      title: kind === 'database' ? 'Untitled database' : isMtg ? `${g.name} Sync · ${shortDate(today)}` : 'Untitled doc',
      ...(isMtg && { mdate: today, att: [s.me] }),
    });
    if (created) onOpenPage(created.id);
  };

  if (pageId) {
    const activeDoc = (s.pages || []).find((x) => x.id === pageId) || s.pageDetails[pageId]?.page;
    const isAsset = activeDoc && (activeDoc.kind === 'file' || activeDoc.kind === 'link');
    return (
      <div className="vt-screen">
        <div className="vp-back-strip">
          <button type="button" className="vt-ctl" onClick={() => onOpenPage(null)}>
            <Icon n="caret-left" /><span>All {isMtg ? 'meetings' : 'docs'} in {g.name}</span>
          </button>
        </div>
        {isAsset ? (
          <DocAssetView key={pageId} pageId={pageId} g={g} onDeleted={() => onOpenPage(null)} />
        ) : (
          <PageEditor
            key={pageId}
            pageId={pageId}
            onOpenPage={onOpenPage}
            onOpenTask={onOpenTask}
            onDeleted={() => onOpenPage(null)}
          />
        )}
      </div>
    );
  }

  const fmtCounts = !isMtg ? {
    all: roots.length,
    page: roots.filter((p) => p.kind === 'page').length,
    file: roots.filter((p) => p.kind === 'file').length,
    link: roots.filter((p) => p.kind === 'link').length,
    database: roots.filter((p) => p.kind === 'database').length,
  } : null;

  return (
    <div className="vt-screen">
      <div className="vt-vbar">
        <div className="vdoc-bar-l">
          <span className="vp-tab-title">{isMtg ? 'Project Meeting Notes' : 'Project Docs'} <em className="num">{roots.length}</em></span>
          {!isMtg && roots.length > 0 && (
            <div className="vdoc-filters" role="tablist" aria-label="Filter project docs by format">
              {[
                ['all', 'All'],
                ['page', 'Pages'],
                ['file', 'Files'],
                ['link', 'Links'],
                ['database', 'Databases'],
              ].filter(([id]) => id === 'all' || fmtCounts[id] > 0).map(([id, lbl]) => (
                <button key={id} type="button" role="tab" aria-selected={fmt === id} className={cx('vdoc-f-pill', fmt === id && 'on')} onClick={() => setFmt(id)}>
                  <span>{lbl}</span>
                  {id !== 'all' && <em className="num">{fmtCounts[id]}</em>}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="vt-ctls">
          {!g.closed && (isMtg ? (
            <button type="button" className="btn orange vt-sm-cta" onClick={() => create('page')}>
              <Icon n="plus" /><span>New meeting note</span>
            </button>
          ) : (
            <Popover.Root open={addOpen} onOpenChange={setAddOpen}>
              <Popover.Trigger className="btn orange vt-sm-cta" aria-label="Add doc to project">
                <Icon n="plus" /><span>Add doc</span><Icon n="caret-down" className="vdoc-chv" />
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner sideOffset={6} align="end" collisionPadding={10} className="vt-pop-pos">
                  <Popover.Popup className="vt-pop-card vdoc-add-pop">
                    <div className="vt-pop-head">Choose doc format</div>
                    <button type="button" className="vt-pop-item vdoc-add-opt" onClick={() => create('page')}>
                      <span className="vdoc-opt-ic"><Icon n="file-text" /></span>
                      <span className="vdoc-opt-tx"><strong>New page</strong><small>Collaborative doc with nested subpages</small></span>
                    </button>
                    <button type="button" className="vt-pop-item vdoc-add-opt" onClick={() => { setAddOpen(false); setModal('upload'); }}>
                      <span className="vdoc-opt-ic"><Icon n="download-simple" /></span>
                      <span className="vdoc-opt-tx"><strong>Upload file</strong><small>PDF, Word, Excel, decks, images or video</small></span>
                    </button>
                    <button type="button" className="vt-pop-item vdoc-add-opt" onClick={() => { setAddOpen(false); setModal('link'); }}>
                      <span className="vdoc-opt-ic"><Icon n="link" /></span>
                      <span className="vdoc-opt-tx"><strong>Attach link</strong><small>Google Docs, Sheets, Drive, Figma or URL</small></span>
                    </button>
                    <div className="vt-pop-div" />
                    <button type="button" className="vt-pop-item vdoc-add-opt" onClick={() => create('database')}>
                      <span className="vdoc-opt-ic"><Icon n="table" /></span>
                      <span className="vdoc-opt-tx"><strong>New database</strong><small>Structured table, board, gallery &amp; rules</small></span>
                    </button>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          ))}
        </div>
      </div>
      <div className="vt-canvas">
        {shown.length > 0 ? (
          <div className="vt-sheet" style={{ '--vt-cols': isMtg ? 'minmax(260px,1.5fr) 124px 140px 130px' : 'minmax(260px,1.5fr) 156px 136px 128px', minWidth: '680px' }} role="table">
            <div className="vt-thead" role="row">
              <div className="vt-th">{isMtg ? 'Meeting' : 'Document'}</div>
              <div className="vt-th">{isMtg ? 'Date' : 'Format'}</div>
              <div className="vt-th">{isMtg ? 'Attendees' : 'Added by'}</div>
              <div className="vt-th">Updated</div>
            </div>
            <div className="vt-tbody">
              {shown.map((p) => (
                <div key={p.id} className="vt-row" role="row" onClick={() => onOpenPage(p.id)}>
                  <div className="vt-c vt-c-task" role="cell">
                    <Icon n={docIconOf(p)} className="vp-row-ic" />
                    <div className="vt-title-wrap">
                      <span className="vt-title trunc">{p.title}</span>
                      {p.kind === 'database' && <span className="vdb-sub-tag">DB</span>}
                      {p.kind === 'link' && p.props?.link?.url && (
                        <a
                          className="vdoc-ext-go"
                          href={p.props.link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open link in new tab"
                          aria-label={`Open ${p.title} in new tab`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Icon n="arrow-square-out" />
                        </a>
                      )}
                      {p.subs > 0 && <span className="vt-chip num">{p.subs} sub</span>}
                    </div>
                    <button type="button" className="vt-open-cue">Open</button>
                  </div>
                  <div className="vt-c" role="cell">
                    <span className={cx('vt-muted-cell trunc', !isMtg && 'vdoc-fmt-tag')}>{isMtg ? (p.mdate ? shortDate(p.mdate) : '—') : docFormatLabel(p)}</span>
                  </div>
                  <div className="vt-c" role="cell">
                    {isMtg ? (p.att?.length > 0 ? <Faces who={p.att.slice(0, 3).map((e) => s.person(e))} size={20} /> : <span className="vt-muted-cell">—</span>)
                      : <span className="vt-muted-cell trunc">{s.first(p.by)}</span>}
                  </div>
                  <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{dayName(p.upd || p.at)}</span></div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="vdoc-empty-wrap">
            <EmptyTasks
              title={roots.length > 0 ? 'No docs in this format' : `No ${isMtg ? 'meeting notes' : 'docs'} in ${g.name} yet`}
              text={isMtg ? 'Capture agendas, attendees, and action points synced straight to Tasks.' : roots.length > 0 ? 'Switch back to All to see every document in this project.' : 'Create a collaborative page, upload a PDF or deck, attach a Google Doc or Figma link, or build a database.'}
            />
            {!isMtg && !g.closed && roots.length === 0 && (
              <div className="vdoc-empty-acts">
                <button type="button" className="btn dark" onClick={() => create('page')}><Icon n="file-text" /><span>New page</span></button>
                <button type="button" className="btn" onClick={() => setModal('upload')}><Icon n="download-simple" /><span>Upload file</span></button>
                <button type="button" className="btn" onClick={() => setModal('link')}><Icon n="link" /><span>Attach link</span></button>
                <button type="button" className="btn" onClick={() => create('database')}><Icon n="table" /><span>New database</span></button>
              </div>
            )}
          </div>
        )}
      </div>

      {modal === 'upload' && (
        <UploadDocDialog
          g={g}
          onClose={() => setModal(null)}
          onCreated={(created) => { setModal(null); if (created) onOpenPage(created.id); }}
        />
      )}
      {modal === 'link' && (
        <AttachLinkDocDialog
          g={g}
          onClose={() => setModal(null)}
          onCreated={(created) => { setModal(null); if (created) onOpenPage(created.id); }}
        />
      )}
    </div>
  );
}
