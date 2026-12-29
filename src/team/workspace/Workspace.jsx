// The team workspace (/team?view=workspace): groups, messages, Activity, online status and Hollers.
// The design was approved as a clickable prototype first; these screens follow it. Rules live in supabase/workspace.sql.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Store } from './store.js';
import { Av, Faces, Icon, NARROW, PHONE, StoreProvider, addDays, cx, is, iso, statusText, useAway, useMedia, useStore } from './kit.jsx';
import { Nav, readRoute, routeUrl } from './nav.js';
import { alertState, chime, later, ready, refresh, setSoundPref, soundPref, turnOff, turnOn } from './alerts.js';
import Chat, { PeoplePanel, PinsPanel, ThreadPanel, closedLine, subOf } from './Chat.jsx';
import GroupForm, { FormHead } from './Group.jsx';
import Me, { PersonPanel } from './Profile.jsx';
import Todo from './Todo.jsx';
import { AllTasks, Office, TaskPeek } from './Tasks.jsx';
import { GoalPeek, GoalsHub } from './Goals.jsx';
import { HollerLobby, HollersHub, ScheduleHollerModal } from './ScheduleHoller.jsx';
import IntegrationsHub from './Integrations.jsx';
import { ProjectHubBar, ProjectPage, ProjectsDirectory } from './Projects.jsx';
import { DocsHub, LockedSpace, VernacularHQ } from './Docs.jsx';
import { UniversalAtOverlay, UniversalHighlightComment } from './InlineComments.jsx';
import Find, { Closed, Info, Jump } from './Find.jsx';
import Holler, { CallBar, Ringing } from './Holler.jsx';
import Ask from './Reach.jsx';
import { applyWsTheme, clearWsTheme, useWsTheme } from './theme.js';
import './workspace.css';
import './theme.css';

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
  const { resolved: themeResolved } = useWsTheme();
  useEffect(() => {
    applyWsTheme(themeResolved);
  }, [themeResolved]);
  useEffect(() => () => clearWsTheme(), []);
  const [route, setRoute] = useState(readRoute), [panel, setPanelNow] = useState(null), [jump, setJump] = useState(false), [taskCmd, setTaskCmd] = useState({ n: 0, a: 0 }), [goalCmd, setGoalCmd] = useState(0), [hollerCmd, setHollerCmd] = useState(0), [schGroup, setSchGroup] = useState(null), [chatSearch, setChatSearch] = useState(false), prev = useRef(null);
  const [sideOpen, setSideOpen] = useState(readSideOpen);
  const toggleSide = useCallback(() => setSideOpen((v) => {
    const next = !v;
    try { localStorage.setItem(SIDE_OPEN, next ? '1' : '0'); } catch { /* private */ }
    return next;
  }), []);
  const clearTaskCmd = useCallback(() => setTaskCmd({ n: 0, a: 0 }), []);
  const clearGoalCmd = useCallback(() => setGoalCmd(0), []);
  const clearHollerCmd = useCallback(() => setHollerCmd(0), []);

  const go = useCallback((r, replace) => {
    const url = routeUrl(r);
    if (url !== window.location.pathname + window.location.search) window.history[replace ? 'replaceState' : 'pushState']({ ws: 1 }, '', url);
    setRoute(r); prev.current = null;
    setPanelNow((p) => { const g = s.groups[r.g]; return r.t ? { task: r.t } : r.gl ? { goal: r.gl } : r.thread ? { thread: r.thread, at: r.at } : is(NARROW) || r.v || g?.kind === 'dm' ? null : p?.people === false ? p : { people: true }; });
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
    goal(id, focusCheckin = false) { setPanelNow((p) => { if (!p?.goal) prev.current = p; return { goal: id, focusCheckin }; }); },
    // opens the chat at that message, with the thread beside it when there is one
    message({ g, id, p }) { if (!g) { go({ v: 'act' }); return; } go({ g, m: p || id, ...(p && { thread: p, at: id }) }); },
    reopen: async (g) => { if (await s.run(s.rpc('ws_close', { p_group: g.id, p_closed: false }).then(() => s.boot()).then(() => true))) { go({ g: g.id }); s.say(`${g.name} is open again`); } },
  }), [go, s]);

  const openNotice = useCallback((n) => {
    if (!n) return;
    if (n.alertId) s.markMentionSeen({ id: n.alertId });
    else if (n.inline) s.markMentionSeen({ type: n.inline.type, target: n.inline.target });
    else if (n.goal) s.markMentionSeen({ type: 'goal', target: n.goal });
    else if (n.task) s.markMentionSeen({ type: 'task', target: n.task });
    s.notice = null; s.bump();
    if (n.holler) { nav.go({ holler: n.holler }); return; }
    if (n.hq) { nav.go({ v: 'hq' }); return; }
    if (n.goal) { nav.go({ v: 'goals', gl: n.goal }); return; }
    if (n.inline) {
      const { type, target, g: pg } = n.inline;
      if (type === 'hq') nav.go({ v: 'hq' });
      else if (type === 'goal') nav.go({ v: 'goals', gl: target });
      else if (type === 'task') nav.task(target);
      else if (type === 'message' && pg) nav.message({ g: pg, id: target });
      else if (type === 'project') nav.go({ v: 'projects', pr: target });
      else if (type === 'page') { if (pg) nav.go({ v: 'projects', pr: pg, tab: 'docs', pg: target }); else nav.go({ v: 'docs', pg: target }); }
      return;
    }
    if (n.task) { nav.go({ v: s.allTasks ? 'tasks' : 'office', t: n.task }); return; }
    if (n.page) { nav.go({ v: 'docs', pg: n.page }); return; }
    const here = s.call.full && n.g === s.call.group;
    if (here) s.call.side = 'chat'; else s.call.full = false;
    if (!here && n.g) nav.message({ g: n.g, id: n.m, p: n.p });
  }, [s, nav]);
  useEffect(() => {
    s.onOpen = openNotice;
    return () => { if (s.onOpen === openNotice) s.onOpen = null; };
  }, [s, openNotice]);

  // where to start: the address, or Vernacular HQ (the front door of Vernacular Workspace)
  const v = route.v === 'hist' ? undefined : route.v, wanted = s.groups[route.g];
  const g = wanted || null, view = v || (g ? 'chat' : phone ? 'list' : 'hq');
  useEffect(() => { if (s.ready) { if (route.t) setPanelNow({ task: route.t }); else if (route.gl) setPanelNow({ goal: route.gl }); else if (!narrow && view === 'chat' && g?.kind !== 'dm' && !panel) setPanelNow({ people: true }); refresh(s); } }, [s.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view === 'chat' && g) { try { localStorage.setItem(LAST, g.id); } catch { /* private window */ } } }, [view, g?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = s.waiting.length;
  const ringId = s.ring?.id || null;
  const ringBy = s.ring?.by || null;
  useEffect(() => {
    const base = `${waiting ? `(${waiting}) ` : ''}Vernacular workspace`;
    if (waiting) navigator.setAppBadge?.(waiting).catch(() => {}); else navigator.clearAppBadge?.().catch(() => {});
    if (!ringId) {
      document.title = base;
      return undefined;
    }
    const ringTitle = `📞 ${s.first(ringBy) || 'Someone'} is hollering…`;
    let flash = true;
    document.title = ringTitle;
    const i = setInterval(() => {
      flash = !flash;
      document.title = flash ? ringTitle : base;
    }, 900);
    return () => {
      clearInterval(i);
      document.title = base;
    };
  }, [waiting, ringId, ringBy]); // eslint-disable-line react-hooks/exhaustive-deps
  // a link from an email or alert straight to a reply opens its thread
  useEffect(() => {
    if (!s.ready || view !== 'chat' || !route.m || route.thread) return;
    const m = s.msgs[g.id]?.list.find((x) => x.thr?.some((y) => y.id === route.m)); if (m) setPanelNow({ thread: m.id, at: route.m });
  }, [s.msgs[g?.id], route.m]); // eslint-disable-line react-hooks/exhaustive-deps

  const fallbackCm = useMemo(() => {
    if (panel?.goal) return { type: 'goal', target: panel.goal };
    if (panel?.task) return { type: 'task', target: panel.task };
    if (view === 'hq') return { type: 'hq', target: 'hq' };
    if (view === 'projects' && route.pr && s.groups[route.pr]) return { type: 'project', target: route.pr };
    if (view === 'docs' && route.pg) return { type: 'page', target: route.pg };
    return null;
  }, [panel?.goal, panel?.task, view, route.pr, route.pg, s.groups]);

  if (s.denied) return <DeniedWorkspaceGate s={s} onDashboard={onDashboard} />;
  if (!s.ready) {
    return (
      <div className="vws" data-ws-theme={themeResolved}>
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
  const ok = { chat: !!g, info: !!g && g.kind !== 'dm', edit: !!g && s.manager && !g.closed, new: s.manager, me: true, act: true, hq: true, docs: true, office: true, goals: true, hollers: true, integrations: true, tasks: true, projects: true, closed: true, find: true }[view] ? view : phone ? 'list' : 'lost';
  const activeProj = ok === 'projects' && route.pr ? s.groups[route.pr] : null;
  const openTaskId = panel?.task || null;
  const openGoalId = panel?.goal || null;
  const show = (['chat', 'info'].includes(ok)) || panel?.person ? panel : null;
  const aside = !show || show.task || show.goal ? null : show.person ? <PersonPanel key={show.person} e={show.person} g={ok === 'chat' || ok === 'info' ? g : null} /> : ok !== 'chat' ? null : show.thread ? <ThreadPanel key={show.thread} g={g} id={show.thread} at={show.at} /> : show.pins ? <PinsPanel key={`pins-${g.id}`} g={g} /> : g.kind !== 'dm' && show.people ? <PeoplePanel g={g} /> : null;
  const inCall = s.call.group && s.call.full;
  const body = {
    chat: () => <Chat key={g.id + (route.m || '')} g={g} at={route.m} searchOpen={chatSearch} onCloseSearch={() => setChatSearch(false)} />,
    info: () => <Info key={g.id} g={g} />, edit: () => <GroupForm key={g.id} g={g} />, new: () => <GroupForm />, me: () => <Me />, act: () => <Todo />,
    hq: () => <VernacularHQ onOpenTask={(tid) => nav.task(tid)} />,
    docs: () => <DocsHub scope={route.scope} pageId={route.pg || null} onNav={(r) => nav.go(r)} onOpenTask={(tid) => nav.task(tid)} />,
    office: () => <Office openTaskId={openTaskId} onOpenTask={(tid) => nav.task(tid)} triggerNew={taskCmd.n} triggerAuto={taskCmd.a} onClearTriggers={clearTaskCmd} />,
    goals: () => <GoalsHub openGoalId={openGoalId} onOpenGoal={(gid, chk) => nav.goal(gid, chk)} triggerNew={goalCmd} onClearTrigger={clearGoalCmd} />,
    hollers: () => <HollersHub triggerNew={hollerCmd} onClearTrigger={clearHollerCmd} />,
    integrations: () => <IntegrationsHub />,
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
  const toast = <StudioToasts toasts={s.toasts} onDismiss={(id) => s.dismissToast(id)} />;
  const stageKey = ok === 'chat' ? `chat-${g?.id || ''}` : ok === 'projects' && activeProj ? `proj-${activeProj.id}` : ok;
  return (
    <Nav.Provider value={nav}>
      <div className="vws" data-ws-theme={themeResolved}>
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
              <Head view={ok} g={g} activeProj={activeProj} panel={panel} chatSearch={chatSearch} onToggleSearch={() => setChatSearch((v) => !v)} onNewTask={() => setTaskCmd((c) => ({ ...c, n: c.n + 1 }))} onAuto={() => setTaskCmd((c) => ({ ...c, a: c.a + 1 }))} onNewGoal={() => setGoalCmd((n) => n + 1)} onScheduleHoller={(gid) => (gid ? setSchGroup(gid) : setHollerCmd((n) => n + 1))} />
            </header>
            {ok === 'chat' && g?.kind === 'project' && <ProjectHubBar g={g} />}
            <CallBar g={ok === 'chat' ? g : null} />
            {!s.online && <div className="strip" role="status"><p>You’re offline. New messages will show when you’re back.</p></div>}
            {s.online && ['hq', 'chat', 'act', 'office', 'tasks', 'projects'].includes(ok) && <Strip />}
            <div key={stageKey} className="ws-stage-in">{body?.()}</div>
          </main>
          {aside && <aside className="panel" aria-label="Details">{aside}</aside>}
        </div>
        {openTaskId && <TaskPeek key={openTaskId} id={openTaskId} onOpen={(tid) => nav.task(tid)} onClose={() => nav.setPanel(null, true)} />}
        {openGoalId && <GoalPeek key={openGoalId} id={openGoalId} focusCheckin={!!panel?.focusCheckin} onOpenGoal={(gid) => nav.goal(gid)} onClose={() => nav.setPanel(null, true)} />}
        <UniversalHighlightComment fallbackContext={fallbackCm} />
        <UniversalAtOverlay fallbackContext={fallbackCm} />
        {inCall && <Holler />}
        {route.holler && !inCall && <HollerLobby code={route.holler} onClose={() => nav.go({ v: 'hollers' })} />}
        {schGroup && <ScheduleHollerModal defaultGroupId={schGroup} onClose={() => setSchGroup(null)} />}
        {jump && <Jump onClose={() => setJump(false)} />}
        {s.ring && s.ring.g !== s.call.group && (s.groups[s.ring.g] || s.ring.group) && (
          <Ringing
            key={s.ring.id}
            onJoin={(x) => {
              if (x.kind !== 'holler') go({ g: x.id });
              s.call.join(x);
            }}
          />
        )}
        {ask && !s.ring && !s.call.group && <Ask key={ask.id} r={ask} />}
        {s.notice && !s.ring && <Notice key={s.notice.id} n={s.notice} onOpen={openNotice} />}
        {toast}
      </div>
    </Nav.Provider>
  );
}

// ── the top line of each screen (clean 48px translucent breadcrumb bar) ──
function Crumb({ root = 'Workspace', title, meta, onBack, backLabel = 'Back to groups' }) {
  return (
    <>
      {onBack && <button type="button" className="back" aria-label={backLabel} onClick={onBack}><Icon n="caret-left" /></button>}
      <div className="t ws-crumb">
        {root && <><span className="ws-c-root">{root}</span><span className="ws-c-sep">/</span></>}
        <h1 className="trunc">{title}</h1>
        {meta != null && meta !== '' && <span className="ws-c-meta num">{meta}</span>}
      </div>
    </>
  );
}

function Head({ view, g, activeProj, panel, chatSearch, onToggleSearch, onNewTask, onAuto, onNewGoal, onScheduleHoller }) {
  const s = useStore(), nav = useNavIn();
  if (view === 'act') return <Crumb title="Activity" meta={s.waiting.length ? `${s.waiting.length} waiting` : ''} onBack={() => nav.go({})} />;
  if (view === 'hq') return <Crumb title="Vernacular HQ" onBack={() => nav.go({})} />;
  if (view === 'docs') return <Crumb title="Playbook & Docs" onBack={() => nav.go({})} />;
  if (view === 'hollers') return <><Crumb title="Hollers" meta={s.scheduledHollers?.length ? `${s.scheduledHollers.length} scheduled` : ''} onBack={() => nav.go({})} /><button type="button" className="btn orange" aria-label="Schedule a Holler" onClick={() => onScheduleHoller?.(null)}><Icon n="calendar" /><span className="lab">Schedule Holler</span></button></>;
  if (view === 'integrations') return <Crumb title="Integrations" onBack={() => nav.go({})} />;
  if (view === 'office') return <><Crumb title="Office" meta={s.myOpenTasks.length ? `${s.myOpenTasks.length} open` : ''} onBack={() => nav.go({})} />{s.hasSpace('all_tasks') && <button type="button" className="btn" aria-label="Automations" onClick={onAuto}><Icon n="arrow-clockwise" /><span className="lab">Automations</span></button>}<button type="button" className="btn orange" aria-label="New task" onClick={onNewTask}><Icon n="plus" /><span className="lab">New task</span></button></>;
  if (view === 'goals') return <><Crumb title="Goal Tracker" meta={s.myActiveGoals.length ? `${s.myActiveGoals.length} active` : ''} onBack={() => nav.go({})} /><button type="button" className="btn orange" aria-label="New goal" onClick={onNewGoal}><Icon n="plus" /><span className="lab">New goal</span></button></>;
  if (view === 'tasks') return <><Crumb title="All Tasks" onBack={() => nav.go({})} />{s.hasSpace('all_tasks') && <><button type="button" className="btn" aria-label="Automations" onClick={onAuto}><Icon n="arrow-clockwise" /><span className="lab">Automations</span></button><button type="button" className="btn orange" aria-label="New task" onClick={onNewTask}><Icon n="plus" /><span className="lab">New task</span></button></>}</>;
  if (view === 'projects') return activeProj
    ? <Crumb root="Projects" title={activeProj.name} onBack={() => nav.go({ v: 'projects' })} backLabel="Back to projects" />
    : <><Crumb title="Projects" onBack={() => nav.go({})} />{s.hasSpace('projects') && s.manager && <button type="button" className="btn orange" aria-label="New project" onClick={() => nav.go({ v: 'new' })}><Icon n="plus" /><span className="lab">New project</span></button>}</>;
  if (view === 'new') return <FormHead title="New group" sub="Line managers" onBack={nav.home} />;
  if (view === 'edit') return <FormHead title="Edit details" sub={g.name} onBack={() => nav.go({ g: g.id, v: 'info' })} />;
  if (view === 'me') return <FormHead title="General settings & profile" sub="Appearance, photo & team details" onBack={nav.home} />;
  if (view === 'closed') return <FormHead title="Closed projects" sub="Archive" onBack={nav.home} />;
  if (view === 'find') return <FormHead title="Search" sub="Messages & files" onBack={nav.home} />;
  if (view === 'info') return <><button type="button" className="back keep" aria-label="Back to the chat" onClick={() => nav.go({ g: g.id })}><Icon n="caret-left" /></button><div className="t ws-crumb"><span className="ws-c-root">{g.kind === 'project' ? 'Project' : 'Channel'}</span><span className="ws-c-sep">/</span><h1 className="trunc">{g.name}</h1></div><button type="button" className="x close" aria-label="Close" onClick={() => nav.go({ g: g.id })}><Icon n="x" /></button></>;
  if (view !== 'chat') return <Crumb root="" title="Not found" />;
  const who = g.who.map((x) => s.person(x.e)), inn = who.filter((x) => x.status !== 'off').length, joining = s.joining(g), live = s.hollers[g.id]?.length, other = g.kind === 'dm' && s.other(g);
  return (
    <>
      <button type="button" className="back" aria-label="Back to groups" onClick={() => nav.go({})}><Icon n="caret-left" /></button>
      <div className="t ws-crumb ws-crumb-chat">
        {other || joining ? <h1 className="trunc">{s.title(g)}</h1> : <button type="button" className="tt" aria-label={`${g.name}, details`} onClick={() => nav.go({ g: g.id, v: 'info' })}><h1 className="trunc">{g.name}</h1><Icon n="caret-right" /></button>}
        <p className="trunc">{g.closed ? closedLine(g, s) : subOf(g, s)}</p>
      </div>
      <div className="ws-util-rail" role="toolbar" aria-label="Chat tools">
        <button type="button" className={cx('ws-u-btn', chatSearch && 'on')} aria-pressed={chatSearch} aria-label="Search in chat" title="Search in this chat" onClick={onToggleSearch}><Icon n="magnifying-glass" /></button>
        <button type="button" className={cx('ws-u-btn', panel?.pins && 'on')} aria-pressed={!!panel?.pins} aria-label="Pinned and bookmarks" title="Pinned & bookmarks" onClick={() => nav.setPanel(panel?.pins ? null : { pins: true })}><Icon n="push-pin" />{g.pins > 0 && <span className="num">{g.pins}</span>}</button>
        {other ? (
          <button type="button" className="ws-u-btn" onClick={() => nav.person(other.e)}><span>Profile</span></button>
        ) : (
          <>
            {!joining && <button type="button" className="ws-u-btn det" onClick={() => nav.go({ g: g.id, v: 'info' })}><span>Details</span></button>}
            <button type="button" className={cx('ws-u-btn ws-u-ppl', panel?.people && 'on')} aria-pressed={!!panel?.people} aria-label={`People, ${inn} of ${who.length} in`} onClick={() => nav.setPanel(panel?.people ? null : { people: true })}>
              <span className="lab"><Faces who={who.filter((x) => x.e !== s.me).slice(0, 3)} size={20} /></span>
              <span className="num">{inn} of {who.length}</span>
            </button>
          </>
        )}
      </div>
      {!g.closed && !joining && s.call.group !== g.id && !(live && !s.call.group) && !(other && !other.active) && (
        <HollerSplitButton g={g} onSchedule={() => onScheduleHoller?.(g.id)} />
      )}
    </>
  );
}
const useNavIn = () => useContext(Nav);

function HollerSplitButton({ g, onSchedule }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const copyLink = () => {
    setOpen(false);
    const url = `${window.location.origin}${routeUrl({ g: g.id })}`;
    navigator.clipboard?.writeText(url).then(() => s.say('Room link copied'));
  };
  return (
    <div className="ws-call-split">
      <button type="button" className="ws-call-main" aria-label="Start a Holler" onClick={() => s.call.join(g)}>
        <Icon n="headphones" />
        <span className="lab">Holler</span>
      </button>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className="ws-call-drop" aria-label="More Holler options" title="Schedule or copy link">
          <Icon n="caret-down" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={10} className="vt-pop-pos">
            <Popover.Popup className="vt-pop-card ws-call-menu">
              <div className="vt-pop-head">Holler</div>
              <button type="button" className="vt-pop-item" onClick={() => { setOpen(false); onSchedule?.(); }}>
                <Icon n="calendar" className="vt-at-ic" />
                <span>Schedule a Holler ahead</span>
              </button>
              <button type="button" className="vt-pop-item" onClick={copyLink}>
                <Icon n="link" />
                <span>Copy room link</span>
              </button>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

function StudioToasts({ toasts = [], onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="ws-toasts" role="status" aria-live="polite" aria-label="Notifications">
      {toasts.map((t, i) => (
        <div key={t.id} className="ws-toast" style={{ '--i': i }}>
          <span className="ws-toast-sq" aria-hidden="true" />
          <span className="ws-toast-tx">{t.text}</span>
          <button type="button" className="ws-toast-x" aria-label="Dismiss" onClick={() => onDismiss(t.id)}>
            <Icon n="x" />
          </button>
        </div>
      ))}
    </div>
  );
}

// ── one quiet strip at a time: marking in, then alerts ──
// a message for me that came while I was looking at something else
function Notice({ n, onOpen }) {
  const s = useStore();
  const shut = () => {
    if (n.alertId) s.markMentionSeen({ id: n.alertId });
    else if (n.inline) s.markMentionSeen({ type: n.inline.type, target: n.inline.target });
    else if (n.goal) s.markMentionSeen({ type: 'goal', target: n.goal });
    else if (n.task) s.markMentionSeen({ type: 'task', target: n.task });
    s.notice = null; s.bump();
  };
  return <div className="notice" role="status"><button type="button" className="nt" onClick={() => onOpen(n)}><Av p={s.person(n.from)} size={36} status={false} /><span><strong className="trunc">{s.person(n.from).name}{n.where && ` in ${n.where}`}</strong><span className="trunc">{n.text}</span></span></button><button type="button" className="x" aria-label="Close" onClick={shut}><Icon n="x" /></button></div>;
}
function Strip() {
  const s = useStore(), [st, setSt] = useState(alertState), [hid, setHid] = useState(false);
  const no = () => { if (st === 'install') sessionStorage.setItem('vws-install', '1'); else later(); setHid(true); };
  // alerts come first: without them, nobody here can be reached
  const askNow = !hid && ['ask', 'install'].includes(st) && !(st === 'install' && sessionStorage.getItem('vws-install'));
  if (askNow && st === 'install') return <div className="strip"><p><strong>To get alerts on your iPhone,</strong> tap Share, then Add to Home Screen, and open it from there.</p><button type="button" className="btn" onClick={no}>Not now</button></div>;
  if (askNow) return <div className="strip"><p><strong>Turn on alerts on this device.</strong> You’ll hear about tags, direct messages and Hollers.</p><button type="button" className="btn" onClick={no}>Not now</button><button type="button" className="btn dark" onClick={async () => { await turnOn(s); setSt(alertState()); }}>Turn on</button></div>;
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
  const anyDocAccess = (s.spaceCatalog?.length
    ? s.spaceCatalog.filter((x) => x.kind === 'docs').map((x) => x.id)
    : ['playbook', 'meetings', 'news', 'hr', 'legal', 'ideas', 'trends', 'resources', 'shared']).some((id) => s.hasSpace(id));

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

      {/* Focus Switcher: sliding capsule indicator across All, Workspace, or Chats */}
      <div className="side-mode" role="tablist" aria-label="Sidebar view" style={{ '--idx': ['all', 'workspace', 'chat'].indexOf(pref.mode) < 0 ? 0 : ['all', 'workspace', 'chat'].indexOf(pref.mode) }}>
        <span className="side-mode-ind" aria-hidden="true" />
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
                <button type="button" className={cx('row act-row', view === 'goals' && 'on')} aria-current={view === 'goals' ? 'page' : undefined} onClick={() => nav.go({ v: 'goals' })}><Icon n="target" className="nav-ic" /><span className="trunc">Goal Tracker</span>{s.myActiveGoals.length > 0 && <b className="num" aria-label={`${s.myActiveGoals.length} active goals`}>{s.myActiveGoals.length}</b>}</button>
                <button type="button" className={cx('row act-row', view === 'projects' && !activeProj && 'on')} aria-current={view === 'projects' && !activeProj ? 'page' : undefined} onClick={() => nav.go({ v: 'projects' })}><Icon n="squares-four" className="nav-ic" /><span className="trunc">Projects</span>{!s.hasSpace('projects') && <Icon n="lock-simple" className="lock" />}</button>
                {s.hasSpace('projects') && projGroups.length > 0 && projGroups.slice(0, 8).map((p) => (
                  <button type="button" key={`pg-${p.id}`} className={cx('row side-sub', view === 'projects' && activeProj?.id === p.id && 'on')} onClick={() => nav.go({ v: 'projects', pr: p.id })}>
                    <span className="trunc">{p.name}</span>
                  </button>
                ))}
                <button type="button" className={cx('row act-row', view === 'tasks' && 'on')} aria-current={view === 'tasks' ? 'page' : undefined} onClick={() => nav.go({ v: 'tasks' })}><Icon n="check-square" className="nav-ic" /><span className="trunc">All Tasks</span>{!s.hasSpace('all_tasks') && <Icon n="lock-simple" className="lock" />}</button>
                <button type="button" className={cx('row act-row', view === 'docs' && 'on')} aria-current={view === 'docs' ? 'page' : undefined} onClick={() => nav.go({ v: 'docs' })}><Icon n="file-text" className="nav-ic" /><span className="trunc">Playbook &amp; Docs</span>{!anyDocAccess && <Icon n="lock-simple" className="lock" />}</button>
                <button type="button" className={cx('row act-row', view === 'hollers' && 'on')} aria-current={view === 'hollers' ? 'page' : undefined} onClick={() => nav.go({ v: 'hollers' })}><Icon n="headphones" className="nav-ic" /><span className="trunc">Hollers</span>{s.scheduledHollers?.length > 0 && <b className="num">{s.scheduledHollers.length}</b>}</button>
                <button type="button" className={cx('row act-row', view === 'integrations' && 'on')} aria-current={view === 'integrations' ? 'page' : undefined} onClick={() => nav.go({ v: 'integrations' })}><Icon n="plugs" className="nav-ic" /><span className="trunc">Integrations</span></button>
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

const ST = [['in', 'In', 'in'], ['busy', 'In a meeting', 'busy'], ['brk', 'On a break', 'busy'], ['off', 'Away', 'off']];
function StatusMenu({ close, onDashboard, onSignOut }) {
  const s = useStore(), nav = useNavIn(), p = s.mine, [leave, setLeave] = useState(null), al = alertState();
  const [snd, setSnd] = useState(() => soundPref());
  const toggleSnd = () => {
    const next = setSoundPref({ on: !snd.on });
    setSnd(next);
    if (next.on) chime('soft', { force: true });
  };
  const { pref: themePref } = useWsTheme();
  const themeLabel = themePref === 'dark' ? 'Dark' : themePref === 'light' ? 'Light' : 'System';
  const opt = (t, f, extra) => <button type="button" className="opt" role="menuitem" onClick={() => { close(); f(); }}>{t}{extra}</button>;
  if (leave !== null) return <form className="pop stat lv-form" onSubmit={async (e) => { e.preventDefault(); if (!leave) return; close(); if (await s.run(s.rpc('ws_go_on_leave', { p_to: leave }).then(() => true))) s.say('Enjoy your leave'); }}>
    <label className="sl">Last day of your leave<input type="date" className="inp" autoFocus min={iso()} max={addDays(iso(), 120)} value={leave} onChange={(e) => setLeave(e.target.value)} /></label><p className="hint">You show as out until then. Messages for you come by email.</p><div className="lb"><button type="button" className="btn" onClick={() => setLeave(null)}>Back</button><button className="btn dark" disabled={!leave}>Start leave</button></div></form>;
  return (
    <div className="pop stat" role="menu">
      <p className="stat-auto-note">Auto-in while active · Out after 1 hr away</p>
      {ST.map(([st, t, c]) => <button type="button" key={t} role="menuitem" className={cx('opt', p.status === st && !p.back && 'cur')} onClick={() => { close(); s.status(st, false); }}><span className={cx('sq', c)} />{t}</button>)}
      <button type="button" role="menuitem" className={cx('opt', p.leave && 'cur')} onClick={() => setLeave('')}><span className="sq off" />On leave</button>
      <hr />{opt('General settings & profile', () => nav.go({ v: 'me' }), <small>{themeLabel}</small>)}
      {['on', 'off', 'ask'].includes(al) && opt('Alerts on this device', () => (al === 'on' ? turnOff(s) : turnOn(s)), <small>{al === 'on' ? 'On' : 'Off'}</small>)}
      {al === 'blocked' && opt('Alerts on this device', () => s.say('Alerts are blocked for this site. Allow them in your browser settings.'), <small>Blocked</small>)}
      <button type="button" className="opt" role="menuitem" onClick={toggleSnd}>Notification sound<small>{snd.on ? 'On' : 'Muted'}</small></button>
      <hr />{onDashboard && opt('Team dashboard', onDashboard)}{onSignOut && opt('Sign out', onSignOut)}
    </div>
  );
}
