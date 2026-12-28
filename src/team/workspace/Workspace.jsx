// The team workspace (/team?view=workspace): groups, messages, Activity, online status and Hollers.
// The design was approved as a clickable prototype first; these screens follow it. Rules live in supabase/workspace.sql.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Store } from './store.js';
import { Av, Faces, Icon, NARROW, PHONE, StoreProvider, addDays, cx, is, iso, mins, statusText, useAway, useMedia, useStore, weekday } from './kit.jsx';
import { Nav, readRoute, routeUrl } from './nav.js';
import { alertState, later, ready, refresh, turnOff, turnOn } from './alerts.js';
import Chat, { PeoplePanel, ThreadPanel, closedLine, subOf } from './Chat.jsx';
import GroupForm, { FormHead } from './Group.jsx';
import Me, { PersonPanel } from './Profile.jsx';
import Todo from './Todo.jsx';
import { AllTasks, Office, TaskPeek } from './Tasks.jsx';
import { ProjectHubBar, ProjectPage, ProjectsDirectory } from './Projects.jsx';
import { DocsHub, LockedSpace, VernacularHQ } from './Docs.jsx';
import Find, { Closed, Info, Jump } from './Find.jsx';
import Holler, { CallBar, Ringing } from './Holler.jsx';
import Ask from './Reach.jsx';
import './workspace.css';

const LAST = 'vws-last';
const SIDE_OPEN = 'vws-side-open';
const lastGroup = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
const readSideOpen = () => { try { return localStorage.getItem(SIDE_OPEN) !== '0'; } catch { return true; } };
const SidebarGlyph = ({ collapsed }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
    <line x1={collapsed ? '6.5' : '7.5'} y1="3.5" x2={collapsed ? '6.5' : '7.5'} y2="16.5" />
    {!collapsed && <rect x="3.5" y="4.5" width="3" height="11" rx="0.5" fill="currentColor" stroke="none" opacity="0.32" />}
  </svg>
);

export default function Workspace({ client, onDashboard, onSignOut }) {
  const store = useMemo(() => new Store(client), [client]);
  useEffect(() => {
    store.start();
    const was = document.body.className, title = document.title; document.body.className = 'ws-body';
    const man = document.querySelector('link[rel=manifest]'), old = man?.getAttribute('href'); man?.setAttribute('href', '/team.webmanifest');
    ready().catch(() => {});
    return () => { store.stop(); document.body.className = was; document.title = title; if (man) man.setAttribute('href', old); };
  }, [store]);
  return <StoreProvider value={store}><Shell onDashboard={onDashboard} onSignOut={onSignOut} /></StoreProvider>;
}

function Shell({ onDashboard, onSignOut }) {
  const s = useStore(), phone = useMedia(PHONE), narrow = useMedia(NARROW);
  const [route, setRoute] = useState(readRoute), [panel, setPanelNow] = useState(null), [jump, setJump] = useState(false), [taskCmd, setTaskCmd] = useState({ n: 0, a: 0 }), prev = useRef(null);
  const [sideOpen, setSideOpen] = useState(readSideOpen);
  const toggleSide = useCallback(() => setSideOpen((v) => {
    const next = !v;
    try { localStorage.setItem(SIDE_OPEN, next ? '1' : '0'); } catch { /* private */ }
    return next;
  }), []);
  const clearTaskCmd = useCallback(() => setTaskCmd({ n: 0, a: 0 }), []);

  const go = useCallback((r, replace) => {
    const url = routeUrl(r);
    if (url !== window.location.pathname + window.location.search) window.history[replace ? 'replaceState' : 'pushState']({ ws: 1 }, '', url);
    setRoute(r); prev.current = null;
    setPanelNow((p) => { const g = s.groups[r.g]; return r.t ? { task: r.t } : r.thread ? { thread: r.thread, at: r.at } : is(NARROW) || r.v || g?.kind === 'dm' ? null : p?.people === false ? p : { people: true }; });
  }, [s]);
  useEffect(() => {
    const f = () => { const r = readRoute(); setRoute(r); setPanelNow(is(NARROW) || r.v || s.groups[r.g]?.kind === 'dm' ? null : { people: true }); };
    const tap = (e) => { if (e.data?.open) { const q = new URLSearchParams(e.data.open); nav.message({ g: q.get('g'), id: q.get('m') }); } };
    const k = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setJump((x) => !x); } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); toggleSide(); } else if (e.key === 'Escape' && !document.querySelector('dialog[open],.hscr')) setPanelNow((p) => (p && !p.people ? null : p)); };
    window.addEventListener('popstate', f); document.addEventListener('keydown', k); navigator.serviceWorker?.addEventListener('message', tap);
    return () => { window.removeEventListener('popstate', f); document.removeEventListener('keydown', k); navigator.serviceWorker?.removeEventListener('message', tap); };
  }, [go]); // eslint-disable-line react-hooks/exhaustive-deps

  const nav = useMemo(() => ({
    go,
    home: () => go(is(PHONE) ? {} : { v: 'hq' }),
    setPanel(p, back) { const b = back ? prev.current : null; prev.current = null; setPanelNow(p || b); },
    person(e) { if (e === s.me) { go({ v: 'me' }); return; } setPanelNow((p) => { if (!p?.person) prev.current = p; return { person: e }; }); },
    task(id) { setPanelNow((p) => { if (!p?.task) prev.current = p; return { task: id }; }); },
    // opens the chat at that message, with the thread beside it when there is one
    message({ g, id, p }) { if (!g) { go({ v: 'act' }); return; } go({ g, m: p || id, ...(p && { thread: p, at: id }) }); },
    reopen: async (g) => { if (await s.run(s.rpc('ws_close', { p_group: g.id, p_closed: false }).then(() => s.boot()).then(() => true))) { go({ g: g.id }); s.say(`${g.name} is open again`); } },
  }), [go, s]);

  // where to start: the address, or Vernacular HQ (the front door of Vernacular Workspace)
  const v = route.v === 'hist' ? undefined : route.v, wanted = s.groups[route.g];
  const g = wanted || null, view = v || (g ? 'chat' : phone ? 'list' : 'hq');
  useEffect(() => { if (s.ready) { if (route.t) setPanelNow({ task: route.t }); else if (!narrow && view === 'chat' && g?.kind !== 'dm' && !panel) setPanelNow({ people: true }); refresh(s); } }, [s.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view === 'chat' && g) { try { localStorage.setItem(LAST, g.id); } catch { /* private window */ } } }, [view, g?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = s.waiting.length;
  useEffect(() => { document.title = `${waiting ? `(${waiting}) ` : ''}Vernacular workspace`; if (waiting) navigator.setAppBadge?.(waiting).catch(() => {}); else navigator.clearAppBadge?.().catch(() => {}); }, [waiting]);
  // a link from an email or alert straight to a reply opens its thread
  useEffect(() => {
    if (!s.ready || view !== 'chat' || !route.m || route.thread) return;
    const m = s.msgs[g.id]?.list.find((x) => x.thr?.some((y) => y.id === route.m)); if (m) setPanelNow({ thread: m.id, at: route.m });
  }, [s.msgs[g?.id], route.m]); // eslint-disable-line react-hooks/exhaustive-deps

  if (s.denied) return <DeniedWorkspaceGate s={s} onDashboard={onDashboard} />;
  if (!s.ready) {
    return (
      <div className="vws">
        <div className="boot">
          <svg className="boot-step" width="60" height="48" viewBox="0 0 60 48" aria-hidden="true">
            <rect className="bs s1" x="0" y="36" width="10" height="12" fill="#F2EEE3" />
            <rect className="bs s2" x="10" y="24" width="12" height="12" fill="#F2EEE3" />
            <rect className="bs s3" x="22" y="12" width="24" height="12" fill="#F2EEE3" />
            <rect className="bs s4" x="46" y="0" width="14" height="12" fill="#F75115" />
          </svg>
          <div className="logo" role="img" aria-label="Vernacular" />
          <p role="status">{s.error ? `${s.error} Trying again…` : 'Opening the workspace…'}</p>
        </div>
      </div>
    );
  }
  const ask = s.reach.find((r) => r.to === s.me && r.state === 'asked');
  const ok = { chat: !!g, info: !!g && g.kind !== 'dm', edit: !!g && s.manager && !g.closed, new: s.manager, me: true, act: true, hq: true, docs: true, office: true, tasks: true, projects: true, closed: true, find: true }[view] ? view : phone ? 'list' : 'lost';
  const activeProj = ok === 'projects' && route.pr ? s.groups[route.pr] : null;
  const openTaskId = panel?.task || null;
  const show = (['chat', 'info'].includes(ok)) || panel?.person ? panel : null;
  const aside = !show || show.task ? null : show.person ? <PersonPanel key={show.person} e={show.person} g={ok === 'chat' || ok === 'info' ? g : null} /> : ok !== 'chat' ? null : show.thread ? <ThreadPanel key={show.thread} g={g} id={show.thread} at={show.at} /> : g.kind !== 'dm' && show.people ? <PeoplePanel g={g} /> : null;
  const inCall = s.call.group && s.call.full;
  const body = {
    chat: () => <Chat key={g.id + (route.m || '')} g={g} at={route.m} />,
    info: () => <Info key={g.id} g={g} />, edit: () => <GroupForm key={g.id} g={g} />, new: () => <GroupForm />, me: () => <Me />, act: () => <Todo />,
    hq: () => <VernacularHQ onOpenTask={(tid) => nav.task(tid)} />,
    docs: () => <DocsHub scope={route.scope} pageId={route.pg || null} onNav={(r) => nav.go(r)} onOpenTask={(tid) => nav.task(tid)} />,
    office: () => <Office openTaskId={openTaskId} onOpenTask={(tid) => nav.task(tid)} triggerNew={taskCmd.n} onClearTriggers={clearTaskCmd} />,
    tasks: () => (s.hasSpace('all_tasks')
      ? <AllTasks openTaskId={openTaskId} onOpenTask={(tid) => nav.task(tid)} triggerNew={taskCmd.n} triggerAuto={taskCmd.a} onClearTriggers={clearTaskCmd} />
      : <LockedSpace spaceId="all_tasks" />),
    projects: () => (!s.hasSpace('projects')
      ? <LockedSpace spaceId="projects" />
      : activeProj
        ? <ProjectPage key={activeProj.id} g={activeProj} tab={route.tab} pageId={route.pg || null} openTaskId={openTaskId} onOpenTask={(tid) => nav.task(tid)} />
        : <ProjectsDirectory />),
    closed: () => <Closed />, find: () => <Find start={route.q} />,
    lost: () => <div className="log"><p className="sysl first">You can’t open that, or it is not here any more.</p></div>,
  }[ok];
  const toast = <div className={cx('toast', s.toast && 'show')} role="status">{s.toast?.text}</div>;
  return (
    <Nav.Provider value={nav}>
      <div className="vws">
        <div className={cx('app', aside && 'has-panel', !sideOpen && 'side-collapsed')} data-view={ok === 'list' ? 'list' : 'chat'} inert={inCall || undefined}>
          <Side view={ok} g={g} activeProj={activeProj} onJump={() => setJump(true)} onDashboard={onDashboard} onSignOut={onSignOut} onCollapse={toggleSide} />
          <main className="main">
            <header className="head">
              <button
                type="button"
                className={cx('side-tog-btn', !sideOpen && 'is-closed')}
                title={sideOpen ? 'Hide workspace sidebar (Ctrl+\\)' : 'Show workspace sidebar (Ctrl+\\)'}
                aria-label={sideOpen ? 'Hide workspace sidebar' : 'Show workspace sidebar'}
                aria-expanded={sideOpen}
                onClick={toggleSide}
              >
                <SidebarGlyph collapsed={!sideOpen} />
              </button>
              <Head view={ok} g={g} activeProj={activeProj} panel={panel} onNewTask={() => setTaskCmd((c) => ({ ...c, n: c.n + 1 }))} onAuto={() => setTaskCmd((c) => ({ ...c, a: c.a + 1 }))} />
            </header>
            {ok === 'chat' && g?.kind === 'project' && <ProjectHubBar g={g} />}
            <CallBar g={ok === 'chat' ? g : null} />
            {!s.online && <div className="strip" role="status"><p>You’re offline. New messages will show when you’re back.</p></div>}
            {s.online && (ok === 'chat' || ok === 'act') && <Strip />}
            {body?.()}
          </main>
          {aside && <aside className="panel" aria-label="Details">{aside}</aside>}
        </div>
        {openTaskId && <TaskPeek key={openTaskId} id={openTaskId} onOpen={(tid) => nav.task(tid)} onClose={() => nav.setPanel(null, true)} />}
        {inCall && <Holler />}
        {jump && <Jump onClose={() => setJump(false)} />}
        {s.ring && !s.call.group && s.groups[s.ring.g] && <Ringing key={s.ring.id} onJoin={(x) => { go({ g: x.id }); s.call.join(x); }} />}
        {s.ring && s.call.group && s.ring.g !== s.call.group && s.groups[s.ring.g] && <Ringing key={s.ring.id} onJoin={(x) => { go({ g: x.id }); s.call.join(x); }} />}
        {ask && !s.ring && !s.call.group && <Ask key={ask.id} r={ask} />}
        {s.notice && !s.ring && <Notice key={s.notice.id} n={s.notice} />}
        {toast}
      </div>
    </Nav.Provider>
  );
}

// ── the top line of each screen ──
function Head({ view, g, activeProj, panel, onNewTask, onAuto }) {
  const s = useStore(), nav = useNavIn();
  if (view === 'act') return <><button type="button" className="back" aria-label="Back to groups" onClick={() => nav.go({})}><Icon n="caret-left" /></button><div className="t"><h1>Activity</h1><p className="trunc">What needs you, from every group</p></div></>;
  if (view === 'hq') return <><button type="button" className="back" aria-label="Back to groups" onClick={() => nav.go({})}><Icon n="caret-left" /></button><div className="t"><h1>Vernacular HQ</h1><p className="trunc">Studio entrance, everyday doors, and access-controlled spaces</p></div></>;
  if (view === 'docs') return <><button type="button" className="back" aria-label="Back to groups" onClick={() => nav.go({})}><Icon n="caret-left" /></button><div className="t"><h1>Playbook &amp; Docs</h1><p className="trunc">Live collaborative pages, SOPs, meeting notes &amp; resources</p></div></>;
  if (view === 'office') return <><button type="button" className="back" aria-label="Back to groups" onClick={() => nav.go({})}><Icon n="caret-left" /></button><div className="t"><h1>Office</h1><p className="trunc">Your personal desk — tasks tagged to you</p></div><button type="button" className="btn orange" aria-label="New task" onClick={onNewTask}><Icon n="plus" /><span className="lab">New task</span></button></>;
  if (view === 'tasks') return <><button type="button" className="back" aria-label="Back to groups" onClick={() => nav.go({})}><Icon n="caret-left" /></button><div className="t"><h1>All Tasks</h1><p className="trunc">Company sheet, subtasks, and deadline accountability</p></div>{s.hasSpace('all_tasks') && <><button type="button" className="btn" aria-label="Automations" onClick={onAuto}><Icon n="arrow-clockwise" /><span className="lab">Automations</span></button><button type="button" className="btn orange" aria-label="New task" onClick={onNewTask}><Icon n="plus" /><span className="lab">New task</span></button></>}</>;
  if (view === 'projects') return activeProj
    ? <><button type="button" className="back" aria-label="Back to projects" onClick={() => nav.go({ v: 'projects' })}><Icon n="caret-left" /></button><div className="t"><h1 className="trunc">{activeProj.name}</h1><p className="trunc">Project page · tasks, deliverables &amp; studio docs</p></div></>
    : <><button type="button" className="back" aria-label="Back to groups" onClick={() => nav.go({})}><Icon n="caret-left" /></button><div className="t"><h1>Projects</h1><p className="trunc">All client projects, leads, timelines, and deliverables</p></div>{s.hasSpace('projects') && s.manager && <button type="button" className="btn orange" aria-label="New project" onClick={() => nav.go({ v: 'new' })}><Icon n="plus" /><span className="lab">New project</span></button>}</>;
  if (view === 'new') return <FormHead title="New group" sub="Only line managers can create groups" onBack={nav.home} />;
  if (view === 'edit') return <FormHead title="Edit details" sub={g.name} onBack={() => nav.go({ g: g.id, v: 'info' })} />;
  if (view === 'me') return <FormHead title="Your profile" sub="This is what the team sees" onBack={nav.home} />;
  if (view === 'closed') return <FormHead title="Closed projects" sub="Finished work, kept to read and search" onBack={nav.home} />;
  if (view === 'find') return <FormHead title="Search" sub="Messages in every group you are in, and your direct messages" onBack={nav.home} />;
  if (view === 'info') return <><button type="button" className="back keep" aria-label="Back to the chat" onClick={() => nav.go({ g: g.id })}><Icon n="caret-left" /></button><div className="t"><h1 className="trunc">{g.name}</h1><p className="trunc">{g.kind === 'project' ? 'Project details' : 'Group details'}</p></div><button type="button" className="x close" aria-label="Close" onClick={() => nav.go({ g: g.id })}><Icon n="x" /></button></>;
  if (view !== 'chat') return <div className="t"><h1>Not found</h1></div>;
  const who = g.who.map((x) => s.person(x.e)), inn = who.filter((x) => x.status !== 'off').length, joining = s.joining(g), live = s.hollers[g.id]?.length, other = g.kind === 'dm' && s.other(g);
  return (
    <>
      <button type="button" className="back" aria-label="Back to groups" onClick={() => nav.go({})}><Icon n="caret-left" /></button>
      <div className="t">{other || joining ? <h1 className="trunc">{s.title(g)}</h1> : <button type="button" className="tt" aria-label={`${g.name}, details`} onClick={() => nav.go({ g: g.id, v: 'info' })}><h1 className="trunc">{g.name}</h1><Icon n="caret-right" /></button>}<p className="trunc">{g.closed ? closedLine(g, s) : subOf(g, s)}</p></div>
      {!g.closed && !joining && s.call.group !== g.id && !(live && !s.call.group) && !(other && !other.active) && <button type="button" className="btn orange" aria-label="Start a Holler" onClick={() => s.call.join(g)}><Icon n="headphones" /><span className="lab">Holler</span></button>}
      {other ? <button type="button" className="btn" onClick={() => nav.person(other.e)}>Profile</button> : <>{!joining && <button type="button" className="btn det" onClick={() => nav.go({ g: g.id, v: 'info' })}>Details</button>}<button type="button" className="btn" aria-pressed={!!panel?.people} aria-label={`People, ${inn} of ${who.length} in`} onClick={() => nav.setPanel(panel?.people ? null : { people: true })}><span className="lab"><Faces who={who.filter((x) => x.e !== s.me).slice(0, 3)} /></span><span className="num">{inn} of {who.length} in</span></button></>}
    </>
  );
}
const useNavIn = () => useContext(Nav);

// ── one quiet strip at a time: marking in, then alerts ──
// a message for me that came while I was looking at something else
function Notice({ n }) {
  const s = useStore(), nav = useNavIn();
  const shut = () => { s.notice = null; s.bump(); };
  return <div className="notice" role="status"><button type="button" className="nt" onClick={() => { if (n.hq) { shut(); nav.go({ v: 'hq' }); return; } if (n.task) { shut(); nav.go({ v: s.allTasks ? 'tasks' : 'office', t: n.task }); return; } if (n.page) { shut(); nav.go({ v: 'docs', pg: n.page }); return; } const here = s.call.full && n.g === s.call.group; if (here) s.call.side = 'chat'; else s.call.full = false; shut(); if (!here) nav.message({ g: n.g, id: n.m, p: n.p }); }}><Av p={s.person(n.from)} size={36} status={false} /><span><strong className="trunc">{s.person(n.from).name}{n.where && ` in ${n.where}`}</strong><span className="trunc">{n.text}</span></span></button><button type="button" className="x" aria-label="Close" onClick={shut}><Icon n="x" /></button></div>;
}
function Strip() {
  const s = useStore(), [st, setSt] = useState(alertState), [hid, setHid] = useState(false), p = s.mine, now = mins(Date.now());
  const work = weekday(iso()) < 5 && now >= 480 && now < 1020, fresh = !p.day || iso(p.day) !== iso();
  const no = () => { if (st === 'install') sessionStorage.setItem('vws-install', '1'); else later(); setHid(true); };
  // alerts come first: without them, nobody here can be reached
  const askNow = !hid && ['ask', 'install'].includes(st) && !(st === 'install' && sessionStorage.getItem('vws-install'));
  if (askNow && st === 'install') return <div className="strip"><p><strong>To get alerts on your iPhone,</strong> tap Share, then Add to Home Screen, and open it from there.</p><button type="button" className="btn" onClick={no}>Not now</button></div>;
  if (askNow) return <div className="strip"><p><strong>Turn on alerts on this device.</strong> You’ll hear about tags, direct messages and Hollers.</p><button type="button" className="btn" onClick={no}>Not now</button><button type="button" className="btn dark" onClick={async () => { await turnOn(s); setSt(alertState()); }}>Turn on</button></div>;
  if (work && fresh && p.status === 'off' && !p.leave) return <div className="strip"><p><strong>You are not marked in yet.</strong> The team sees you as out.</p><button type="button" className="btn" onClick={() => s.status('in', true)}>I’m on site</button><button type="button" className="btn dark" onClick={() => s.status('in')}>I’m in</button></div>;
  return null;
}

// ── the black column (collapsible Workspace / Chat sections + focus mode) ──
const SIDE_PREF = 'vws-side-pref';
function readSidePref() {
  try { return JSON.parse(localStorage.getItem(SIDE_PREF) || '{}'); } catch { return {}; }
}
function Side({ view, g, activeProj, onJump, onDashboard, onSignOut, onCollapse }) {
  const s = useStore(), nav = useNavIn(), [menu, setMenu] = useState(false), me = s.mine, ref = useAway(menu, () => setMenu(false));
  const [pref, setPref] = useState(() => ({ mode: 'all', ws: true, chat: true, projChat: true, dms: true, ...readSidePref() }));
  const patchPref = (next) => setPref((p) => {
    const out = { ...p, ...next };
    try { localStorage.setItem(SIDE_PREF, JSON.stringify(out)); } catch { /* private */ }
    return out;
  });

  const groups = Object.values(s.groups).filter((x) => !x.closed), closed = Object.values(s.groups).length - groups.length, waiting = s.waiting.length, myTasks = s.myOpenTasks.length;
  const projGroups = groups.filter((x) => x.kind === 'project');
  const teamGroups = groups.filter((x) => x.kind === 'team');
  const dmGroups = s.dms();
  const chatUnread = groups.reduce((acc, x) => acc + (x.tags || x.unread || 0), 0);
  const wsBadge = waiting + myTasks;
  const anyDocAccess = ['playbook', 'meetings', 'news', 'hr_legal', 'ideas', 'trends', 'resources', 'shared'].some((id) => s.hasSpace(id));

  const order = (a, b) => !!b.auto - !!a.auto || (a.auto && b.auto ? (a.auto === 'all' ? -1 : 1) : new Date(b.at) - new Date(a.at));
  const row = (x) => {
    const on = view === 'chat' && g?.id === x.id, dm = x.kind === 'dm', fresh = !x.opened && s.joining(x), mine = s.call.group === x.id, title = s.title(x);
    const badge = x.tags || x.unread;
    return <button type="button" key={x.id} className={cx('row', dm ? 'person' : 'group', (x.unread > 0 || fresh) && !on && 'unread', on && 'on')} aria-current={on ? 'page' : undefined} onClick={() => nav.go({ g: x.id })}>{dm && <Av p={s.other(x)} size={22} />}<span className="trunc">{title}</span>{(s.hollers[x.id]?.length > 0 || mine) && <Icon n="headphones" className="hol" label="Holler on now" />}{fresh && <span className="fresh">New</span>}{x.auto === 'managers' && <Icon n="lock-simple" className="lock" />}{badge > 0 && !on && <b className="num" aria-label={`${badge} unread`}>{badge}</b>}</button>;
  };
  const showWs = pref.mode === 'all' || pref.mode === 'workspace';
  const showChat = pref.mode === 'all' || pref.mode === 'chat';

  // leaving the page would end a Holler, so during one the dashboard opens in a new tab
  const home = onDashboard && (() => (s.call.group ? window.open(import.meta.env.DEV ? '/team?demo' : '/team') : onDashboard()));
  return (
    <aside className="side" aria-label="Workspace">
      <div className="side-top-row">
        <button type="button" className="logo-btn" aria-label="Vernacular HQ" onClick={() => nav.go({ v: 'hq' })}>
          <div className="logo" role="img" aria-label="Vernacular" />
        </button>
        <button type="button" className="side-hide-btn" title="Hide sidebar (Ctrl+\)" aria-label="Hide workspace sidebar" onClick={onCollapse}>
          <Icon n="caret-left" />
        </button>
      </div>
      {home && <button type="button" className="home" onClick={home}><Icon n="caret-left" />Team dashboard</button>}
      <button type="button" className="find" onClick={onJump}><Icon n="magnifying-glass" /><span>Search</span><kbd>Ctrl K</kbd></button>

      {/* Focus Switcher: view All, Workspace only, or Chats only */}
      <div className="side-mode" role="tablist" aria-label="Sidebar view">
        {[['all', 'All'], ['workspace', 'Workspace'], ['chat', 'Chat']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={pref.mode === id} className={cx(pref.mode === id && 'on')} onClick={() => patchPref({ mode: id })}>
            {label}
            {id === 'chat' && pref.mode !== 'chat' && chatUnread > 0 && <i className="side-dot" />}
            {id === 'workspace' && pref.mode !== 'workspace' && waiting > 0 && <i className="side-dot" />}
          </button>
        ))}
      </div>

      <nav className="lists" aria-label="Groups and people">
        {/* Always pinned front door */}
        <button type="button" className={cx('row act-row', view === 'hq' && 'on')} aria-current={view === 'hq' ? 'page' : undefined} onClick={() => nav.go({ v: 'hq' })}>
          <Icon n="house" className="nav-ic" /><span className="trunc">Vernacular HQ</span>
          {s.admin && s.accessRequests.length > 0 && <b className="num" aria-label={`${s.accessRequests.length} access requests`}>{s.accessRequests.length}</b>}
        </button>

        {/* Collapsible Workspace / Activity Section */}
        {showWs && (
          <div className="side-grp">
            <div className="sec sec-tog">
              <button type="button" className="sec-btn" aria-expanded={pref.ws} onClick={() => patchPref({ ws: !pref.ws })}>
                <Icon n="caret-right" className={cx('sec-chev', pref.ws && 'open')} />
                <span>Workspace</span>
                {!pref.ws && wsBadge > 0 && <b className="num">{wsBadge}</b>}
              </button>
            </div>
            {pref.ws && (
              <>
                <button type="button" className={cx('row act-row', waiting > 0 && 'unread', view === 'act' && 'on')} aria-current={view === 'act' ? 'page' : undefined} onClick={() => nav.go({ v: 'act' })}><Icon n="bell" className="nav-ic" /><span className="trunc">Activity</span>{waiting > 0 && <b className="num" aria-label={`${waiting} waiting for you`}>{waiting}</b>}</button>
                <button type="button" className={cx('row act-row', view === 'office' && 'on')} aria-current={view === 'office' ? 'page' : undefined} onClick={() => nav.go({ v: 'office' })}><Icon n="briefcase" className="nav-ic" /><span className="trunc">Office</span>{myTasks > 0 && <b className="num" aria-label={`${myTasks} open on your desk`}>{myTasks}</b>}</button>
                <button type="button" className={cx('row act-row', view === 'projects' && !activeProj && 'on')} aria-current={view === 'projects' && !activeProj ? 'page' : undefined} onClick={() => nav.go({ v: 'projects' })}><Icon n="squares-four" className="nav-ic" /><span className="trunc">Projects</span>{!s.hasSpace('projects') && <Icon n="lock-simple" className="lock" />}</button>
                {s.hasSpace('projects') && projGroups.length > 0 && projGroups.slice(0, 8).map((p) => (
                  <button type="button" key={`pg-${p.id}`} className={cx('row side-sub', view === 'projects' && activeProj?.id === p.id && 'on')} onClick={() => nav.go({ v: 'projects', pr: p.id })}>
                    <span className="trunc">{p.name}</span>
                  </button>
                ))}
                <button type="button" className={cx('row act-row', view === 'tasks' && 'on')} aria-current={view === 'tasks' ? 'page' : undefined} onClick={() => nav.go({ v: 'tasks' })}><Icon n="check-square" className="nav-ic" /><span className="trunc">All Tasks</span>{!s.hasSpace('all_tasks') && <Icon n="lock-simple" className="lock" />}</button>
                <button type="button" className={cx('row act-row', view === 'docs' && 'on')} aria-current={view === 'docs' ? 'page' : undefined} onClick={() => nav.go({ v: 'docs' })}><Icon n="file-text" className="nav-ic" /><span className="trunc">Playbook &amp; Docs</span>{!anyDocAccess && <Icon n="lock-simple" className="lock" />}</button>
              </>
            )}
          </div>
        )}

        {/* Collapsible Chats Section */}
        {showChat && (
          <div className="side-grp">
            <div className="sec sec-tog">
              <button type="button" className="sec-btn" aria-expanded={pref.chat} onClick={() => patchPref({ chat: !pref.chat })}>
                <Icon n="caret-right" className={cx('sec-chev', pref.chat && 'open')} />
                <span>Chats</span>
                {!pref.chat && chatUnread > 0 && <b className="num">{chatUnread}</b>}
              </button>
            </div>
            {pref.chat && (
              <>
                <div className="sec sec-sub">Team</div>
                {teamGroups.sort(order).map(row)}

                {(s.manager || closed > 0 || projGroups.length > 0) && (
                  <>
                    <div className="sec sec-sub">
                      <button type="button" className="sec-btn" aria-expanded={pref.projChat} onClick={() => patchPref({ projChat: !pref.projChat })}>
                        <Icon n="caret-right" className={cx('sec-chev', pref.projChat && 'open')} />
                        <span>Project chats</span>
                      </button>
                      {s.manager && <button type="button" aria-label="New group" title="New group" onClick={() => nav.go({ v: 'new' })}><Icon n="plus" /></button>}
                    </div>
                    {pref.projChat && (
                      <>
                        {projGroups.sort(order).map(row)}
                        {closed > 0 && <button type="button" className={cx('row shutr', view === 'closed' && 'on')} aria-current={view === 'closed' ? 'page' : undefined} onClick={() => nav.go({ v: 'closed' })}><span className="trunc">Closed projects</span><b className="num">{closed}</b></button>}
                      </>
                    )}
                  </>
                )}

                <div className="sec sec-sub">
                  <button type="button" className="sec-btn" aria-expanded={pref.dms} onClick={() => patchPref({ dms: !pref.dms })}>
                    <Icon n="caret-right" className={cx('sec-chev', pref.dms && 'open')} />
                    <span>Direct messages</span>
                  </button>
                  <button type="button" aria-label="Message someone" title="Message someone" onClick={onJump}><Icon n="plus" /></button>
                </div>
                {pref.dms && (
                  <>
                    {dmGroups.map(row)}
                    {!dmGroups.length && <button type="button" className="row start-dm" onClick={onJump}><span className="trunc">Message someone</span></button>}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </nav>
      <div ref={ref}>
        {menu && <StatusMenu close={() => setMenu(false)} onDashboard={home} onSignOut={onSignOut} />}
        <button type="button" className="me" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)}><Av p={me} /><div><strong className="trunc">{me.name}</strong><small>{statusText(me)}</small></div><Icon n="caret-down" /></button>
      </div>
    </aside>
  );
}

function DeniedWorkspaceGate({ s, onDashboard }) {
  const [req, setReq] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    s.rpc('ws_access_my_status').then((list) => {
      const hit = (list || []).find((r) => r.type === 'workspace' && r.status === 'pending');
      if (hit) setReq(hit);
    }).catch(() => {});
  }, [s]);
  const ask = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const out = await s.rpc('ws_access_request', { p_type: 'workspace', p_key: 'workspace', p_note: note.trim() });
      setReq(out);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  return (
    <div className="vws">
      <div className="boot vhq-denied">
        <div className="logo" role="img" aria-label="Vernacular" />
        <h2 style={{ color: '#fff', fontSize: 22, fontWeight: 700, letterSpacing: '-0.03em' }}>
          {req ? 'Workspace access requested' : 'You don’t have access to Vernacular Workspace yet'}
        </h2>
        <p role="status">
          {req
            ? 'We notified Vernacular admins. Refresh once approved to enter Vernacular HQ, Office, Projects, and Docs.'
            : 'Request access below and an admin can unlock your workspace seat in one click.'}
        </p>
        {err && <p className="err">{err}</p>}
        {!req ? (
          <form onSubmit={ask} className="vhq-denied-form">
            <input className="inp" maxLength={300} placeholder="Optional note for the admin…" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="vhq-denied-acts">
              <button type="submit" className="btn orange" disabled={busy}>{busy ? 'Sending…' : 'Request workspace access'}</button>
              {onDashboard && <button type="button" className="btn" onClick={onDashboard}>Team dashboard</button>}
            </div>
          </form>
        ) : (
          <div className="vhq-denied-acts">
            <button type="button" className="btn orange" onClick={() => s.boot().catch(() => {})}>Check access</button>
            {onDashboard && <button type="button" className="btn" onClick={onDashboard}>Team dashboard</button>}
          </div>
        )}
      </div>
    </div>
  );
}

const ST = [['in', false, 'In', 'in'], ['in', true, 'On site', 'in'], ['busy', false, 'In a meeting', 'busy'], ['brk', false, 'On a break', 'busy'], ['off', false, 'Finished for today', 'off']];
function StatusMenu({ close, onDashboard, onSignOut }) {
  const s = useStore(), nav = useNavIn(), p = s.mine, [leave, setLeave] = useState(null), al = alertState();
  const opt = (t, f, extra) => <button type="button" className="opt" role="menuitem" onClick={() => { close(); f(); }}>{t}{extra}</button>;
  if (leave !== null) return <form className="pop stat lv-form" onSubmit={async (e) => { e.preventDefault(); if (!leave) return; close(); if (await s.run(s.rpc('ws_go_on_leave', { p_to: leave }).then(() => true))) s.say('Enjoy your leave'); }}>
    <label className="sl">Last day of your leave<input type="date" className="inp" autoFocus min={iso()} max={addDays(iso(), 120)} value={leave} onChange={(e) => setLeave(e.target.value)} /></label><p className="hint">You show as out until then. Messages for you come by email.</p><div className="lb"><button type="button" className="btn" onClick={() => setLeave(null)}>Back</button><button className="btn dark" disabled={!leave}>Start leave</button></div></form>;
  return (
    <div className="pop stat" role="menu">
      {ST.map(([st, site, t, c]) => <button type="button" key={t} role="menuitem" className={cx('opt', p.status === st && !!p.site === site && !p.back && (st !== 'off' || statusText(p) === t) && 'cur')} onClick={() => { close(); s.status(st, site); }}><span className={cx('sq', c)} />{t}</button>)}
      <button type="button" role="menuitem" className={cx('opt', p.leave && 'cur')} onClick={() => setLeave('')}><span className="sq off" />On leave</button>
      <hr />{opt('Your profile', () => nav.go({ v: 'me' }))}
      {['on', 'off', 'ask'].includes(al) && opt('Alerts on this device', () => (al === 'on' ? turnOff(s) : turnOn(s)), <small>{al === 'on' ? 'On' : 'Off'}</small>)}
      {al === 'blocked' && opt('Alerts on this device', () => s.say('Alerts are blocked for this site. Allow them in your browser settings.'), <small>Blocked</small>)}
      <hr />{onDashboard && opt('Team dashboard', onDashboard)}{onSignOut && opt('Sign out', onSignOut)}
    </div>
  );
}
