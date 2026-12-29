// Phase 2: Unified Projects Directory (All Projects, By Lead, By Manager, Deliverables, Closed)
// + Tabbed Project Hub Bar (Chat · Tasks · Deliverables · Files) + Project-Scoped Tasks View.
import { useContext, useEffect, useMemo, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Faces, HighlightedText, Icon, cx, iso, some, useStore } from './kit.jsx';
import { Nav } from './nav.js';
import {
  DateRemindPanel, FieldsPopover, PRIORITIES, PeoplePopover, ViewControlPopover, shortDate,
} from './TaskCells.jsx';
import { EmptyTasks, GlidingTabs, NewTaskDialog, TaskBoard, TaskGrid } from './Tasks.jsx';
import { StatusMark, formatDue } from './TaskCells.jsx';
import DeliverablesTracker from './Deliverables.jsx';
import { ProjectPagesTab } from './Docs.jsx';
import { HighlightCommentLayer, InlineCommentPopover, InlineCommentsDrawer, groupThreads } from './InlineComments.jsx';

const DEFAULT_STUDIO_CHECKS = [
  { id: 'c1', text: 'Client brief, objectives & KPIs locked', done: false },
  { id: 'c2', text: 'Creator / influencer shortlist & rates approved', done: false },
  { id: 'c3', text: 'Deliverables timeline & approval owners signed off', done: false },
  { id: 'c4', text: 'Contracts & payment requests submitted', done: false },
  { id: 'c5', text: 'Final campaign report & proof-of-work archived', done: false },
];

export const PROJECT_STAGES = [
  { id: 'idea', label: 'Idea', color: '#8C887F', hollow: true },
  { id: 'planning', label: 'Planning', color: '#925CF8' },
  { id: 'in_progress', label: 'In progress', color: '#025BE0' },
  { id: 'pending', label: 'Pending', color: '#FDC319' },
  { id: 'completed', label: 'Completed', color: '#07A11C' },
  { id: 'archived', label: 'Archived', color: '#8C887F' },
];
export const STAGE_MAP = Object.fromEntries(PROJECT_STAGES.map((x) => [x.id, x]));

export const PROJECT_TEMPLATES = [
  { id: '', label: 'Blank project', desc: 'Start with a clean hub (Chat, Tasks, Deliverables, Files)' },
  { id: 'chorus', label: 'Chorus / Creator campaign', desc: 'Pre-loads 5 creator-campaign tasks + 3 deliverables rows' },
  { id: 'smm', label: 'Social Media (SMM)', desc: 'Pre-loads monthly calendar, production, community & report items' },
  { id: 'brand', label: 'Brand Identity', desc: 'Pre-loads discovery, moodboards, identity system & guidelines' },
];

export function StagePopover({ value, canEdit = false, onChange, align = 'start', dark = false }) {
  const [open, setOpen] = useState(false);
  const cur = STAGE_MAP[value] || PROJECT_STAGES[2];
  if (!canEdit) {
    return (
      <span className={cx('vt-stage-ro', dark && 'dark')}>
        <span className={cx('vt-sq', cur.hollow && 'hollow')} style={{ '--sqc': cur.color, width: 8, height: 8 }} aria-hidden="true" />
        <span>{cur.label}</span>
      </span>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-cell-btn', dark && 'on-dark')} aria-label={`Stage: ${cur.label}`} onClick={(e) => e.stopPropagation()}>
        <span className={cx('vt-sq', cur.hollow && 'hollow')} style={{ '--sqc': cur.color, width: 8, height: 8 }} aria-hidden="true" />
        <span className="trunc">{cur.label}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Project stage</div>
            {PROJECT_STAGES.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={cx('vt-pop-item', opt.id === cur.id && 'selected')}
                onClick={() => { onChange(opt.id); setOpen(false); }}
              >
                <span className={cx('vt-sq', opt.hollow && 'hollow')} style={{ '--sqc': opt.color, width: 8, height: 8 }} aria-hidden="true" />
                <span>{opt.label}</span>
                {opt.id === cur.id && <Icon n="check" className="vt-pop-ck" />}
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function SinglePersonPopover({ value, canEdit = false, label = 'Person', emptyText = 'Unassigned', onChange, align = 'start', dark = false }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const person = value ? s.person(value) : null;
  if (!canEdit) {
    return (
      <span className={cx('vt-stage-ro', dark && 'dark', !person && 'empty')}>
        {person ? <><Av p={person} size={20} status={false} /><span className="trunc">{s.first(value)}</span></> : <span>{emptyText}</span>}
      </span>
    );
  }
  const list = s.team.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(''); }}>
      <Popover.Trigger className={cx('vt-cell-btn', !person && 'empty', dark && 'on-dark')} aria-label={`${label}: ${person ? person.name : emptyText}`} onClick={(e) => e.stopPropagation()}>
        {person ? <><Av p={person} size={20} status={false} /><span className="trunc">{s.first(value)}</span></> : <span>{emptyText}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-search">
              <Icon n="magnifying-glass" />
              <input value={q} placeholder={`Choose ${label.toLowerCase()}…`} aria-label={`Choose ${label}`} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="vt-pop-scroll">
              {value && (
                <button type="button" className="vt-pop-item danger" onClick={() => { onChange(null); setOpen(false); }}>
                  <span>Clear {label.toLowerCase()}</span>
                </button>
              )}
              {list.map((p) => (
                <button key={p.e} type="button" className={cx('vt-pop-item', value === p.e && 'selected')} onClick={() => { onChange(p.e); setOpen(false); }}>
                  <Av p={p} size={22} status={false} />
                  <span className="trunc">{p.name}{p.e === s.me ? ' (you)' : ''}</span>
                  {value === p.e && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function TimelinePopover({ start, end, canEdit, onChange }) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState('start'); // start | end
  const label = start && end ? `${shortDate(start)} → ${shortDate(end)}` : start ? `From ${shortDate(start)}` : end ? `Due ${shortDate(end)}` : 'Set timeline';
  if (!canEdit) return <span className={cx('vt-muted-cell num', !start && !end && 'empty')}>{start || end ? label : '—'}</span>;
  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setPicking('start'); }}>
      <Popover.Trigger className={cx('vt-cell-btn vt-due-btn num', !start && !end && 'empty')} onClick={(e) => e.stopPropagation()}>
        <span className="trunc">{label}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-cal" onClick={(e) => e.stopPropagation()}>
            <div className="vt-tl-tabs">
              <button type="button" className={cx(picking === 'start' && 'on')} onClick={() => setPicking('start')}>Start{start ? ` · ${shortDate(start)}` : ''}</button>
              <button type="button" className={cx(picking === 'end' && 'on')} onClick={() => setPicking('end')}>End{end ? ` · ${shortDate(end)}` : ''}</button>
            </div>
            <DateRemindPanel
              key={picking}
              initialDate={picking === 'start' ? start : end}
              initialRemind="none"
              submitLabel={picking === 'start' ? 'Set start' : 'Set end'}
              onSubmit={({ due }) => {
                if (picking === 'start') { onChange({ start: due }); setPicking('end'); }
                else { onChange({ end: due }); setOpen(false); }
              }}
              onClear={() => { onChange(picking === 'start' ? { start: null } : { end: null }); setOpen(false); }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const mgrsOf = (g) => (Array.isArray(g?.mgrs) && g.mgrs.length ? g.mgrs : (g?.mgr ? [g.mgr] : []));

// ── Unified Projects Directory Screen (v = 'projects') ──
export function ProjectsDirectory() {
  const s = useStore(), nav = useContext(Nav);
  const [view, setView] = useState('all'); // all | lead | mgr | deliverables | closed
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [leadFilter, setLeadFilter] = useState('');

  useEffect(() => { if (s.tasks === null) s.loadTasks(); if (s.deliverables === null) s.loadDeliverables(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const allProjects = useMemo(
    () => Object.values(s.groups).filter((g) => g.kind === 'project').sort((a, b) => new Date(b.last || b.at) - new Date(a.last || a.at)),
    [s.groups],
  );
  const openProjects = useMemo(() => allProjects.filter((g) => !g.closed), [allProjects]);
  const closedProjects = useMemo(() => allProjects.filter((g) => g.closed), [allProjects]);
  const delivCount = (s.deliverables || []).filter((d) => !d.live).length;

  // Live task/deliverable counts computed from loaded store (falls back to boot rollups)
  const taskCountFor = (gid) => (s.tasks ? s.tasks.filter((t) => !t.p && t.g === gid && t.status !== 'done').length : (s.groups[gid]?.open_tasks || 0));
  const delivStatsFor = (gid) => {
    if (!s.deliverables) return { open: s.groups[gid]?.deliv_open || 0, live: s.groups[gid]?.deliv_live || 0 };
    const list = s.deliverables.filter((d) => d.g === gid);
    return { open: list.filter((d) => !d.live).length, live: list.filter((d) => d.live).length };
  };

  const shown = useMemo(() => {
    const src = view === 'closed' ? closedProjects : openProjects;
    const ql = q.trim().toLowerCase();
    return src.filter((g) => {
      if (stage && (g.stage || 'in_progress') !== stage) return false;
      if (leadFilter && g.lead !== leadFilter) return false;
      if (ql && !`${g.name} ${g.client} ${(g.services || []).join(' ')}`.toLowerCase().includes(ql)) return false;
      return true;
    });
  }, [view, openProjects, closedProjects, stage, leadFilter, q]);

  const canEdit = (g) => s.manager || s.admin || g.lead === s.me || mgrsOf(g).includes(s.me);

  const groupedBoard = (field) => {
    const map = new Map();
    for (const g of shown) {
      const keys = field === 'mgr' ? (mgrsOf(g).length ? mgrsOf(g) : ['_un']) : [g[field] || '_un'];
      for (const k of keys) {
        if (!map.has(k)) map.set(k, { key: k, person: k !== '_un' ? s.person(k) : null, items: [] });
        map.get(k).items.push(g);
      }
    }
    return [...map.values()];
  };

  const tabItems = [
    { id: 'all', label: 'All projects', count: openProjects.length },
    { id: 'lead', label: 'By Lead' },
    { id: 'mgr', label: 'By Manager' },
    { id: 'deliverables', label: 'Deliverables', count: delivCount },
    ...(closedProjects.length > 0 ? [{ id: 'closed', label: 'Closed', count: closedProjects.length }] : []),
  ];

  const openProjectPage = (g, tab) => nav.go({ v: 'projects', pr: g.id, ...(tab && tab !== 'content' ? { tab } : {}) });

  return (
    <div className="vt-screen">
      <div className="vt-vbar">
        <GlidingTabs items={tabItems} value={view} onChange={setView} label="Projects views" />
        {view !== 'deliverables' && (
          <div className="vt-ctls">
            <label className="vt-search">
              <Icon n="magnifying-glass" />
              <input value={q} placeholder="Search projects…" aria-label="Search projects" onChange={(e) => setQ(e.target.value)} />
              {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')}><Icon n="x" /></button>}
            </label>
            <ViewControlPopover label="Stage" value={stage} defaultValue="" onChange={setStage}
              options={[{ value: '', label: 'All stages' }, ...PROJECT_STAGES.map((x) => ({ value: x.id, label: x.label, dot: x.color }))]} />
            <ViewControlPopover label="Lead" value={leadFilter} defaultValue="" onChange={setLeadFilter}
              options={[{ value: '', label: 'All leads' }, ...s.team.map((p) => ({ value: p.e, label: p.e === s.me ? `${p.name} (you)` : p.name }))]} />
          </div>
        )}
      </div>

      {view === 'deliverables' ? (
        <DeliverablesTracker />
      ) : (
        <div className="vt-canvas">
          {view === 'lead' || view === 'mgr' ? (
            <div className="vt-board">
              {groupedBoard(view).map((col) => (
                <section key={col.key} className="vt-col">
                  <header className="vt-col-h">
                    {col.person ? <Av p={col.person} size={20} status={false} /> : <span className="vt-sq hollow" style={{ '--sqc': '#8C887F', width: 8, height: 8 }} />}
                    <strong>{col.person ? col.person.name : 'Unassigned'}</strong>
                    <span className="num">{col.items.length}</span>
                  </header>
                  <div className="vt-cards">
                    {col.items.map((g) => {
                      const st = STAGE_MAP[g.stage || 'in_progress'] || PROJECT_STAGES[2];
                      const tc = taskCountFor(g.id), ds = delivStatsFor(g.id);
                      return (
                        <article key={g.id} className="vt-card" onClick={() => openProjectPage(g)}>
                          <div className="vt-card-top">
                            <span className="vt-card-g trunc">{g.client || some(g.services) || 'Client project'}</span>
                            <span className="vt-stage-ro">
                              <span className={cx('vt-sq', st.hollow && 'hollow')} style={{ '--sqc': st.color, width: 7, height: 7 }} />
                              <small>{st.label}</small>
                            </span>
                          </div>
                          <h4>{g.name}</h4>
                          <div className="vt-card-f">
                            {tc > 0 && <span className="vt-chip num">{tc} open tasks</span>}
                            {(ds.open + ds.live) > 0 && <span className="vt-chip num">{ds.live}/{ds.open + ds.live} live</span>}
                            {g.who?.length > 0 && <span className="vt-card-av"><Faces who={g.who.slice(0, 3).map((x) => s.person(x.e))} size={20} /></span>}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
              {!shown.length && <EmptyTasks title="No projects match" text="Clear your filters or create a new project." />}
            </div>
          ) : shown.length > 0 ? (
            <div className="vt-sheet" style={{ '--vt-cols': 'minmax(250px,1.4fr) 128px 136px 136px 156px 96px 128px', minWidth: '1020px' }} role="table" aria-label="Projects table">
              <div className="vt-thead" role="row">
                <div className="vt-th">Project</div>
                <div className="vt-th">Stage</div>
                <div className="vt-th">Lead</div>
                <div className="vt-th">Managers</div>
                <div className="vt-th">Timeline</div>
                <div className="vt-th">Tasks</div>
                <div className="vt-th">Deliverables</div>
              </div>
              <div className="vt-tbody">
                {shown.map((g) => {
                  const tc = taskCountFor(g.id), ds = delivStatsFor(g.id), totalD = ds.open + ds.live;
                  const ed = canEdit(g) && !g.closed;
                  return (
                    <div key={g.id} className="vt-row" role="row" onClick={() => openProjectPage(g)}>
                      <div className="vt-c vt-c-task" role="cell">
                        <div className="vt-proj-cell">
                          <strong className="vt-title trunc">{g.name}</strong>
                          <small className="trunc">{[g.client, some(g.services)].filter(Boolean).join(' · ') || 'Project page'}</small>
                        </div>
                        <button type="button" className="vt-open-cue" onClick={(e) => { e.stopPropagation(); openProjectPage(g); }}>Open</button>
                      </div>
                      <div className="vt-c" role="cell">
                        <StagePopover value={g.stage || 'in_progress'} canEdit={ed} onChange={(stageNext) => s.updateProjectMeta(g.id, { stage: stageNext })} />
                      </div>
                      <div className="vt-c" role="cell">
                        <SinglePersonPopover value={g.lead} canEdit={ed} label="Project lead" onChange={(lead) => s.updateProjectMeta(g.id, { lead })} />
                      </div>
                      <div className="vt-c" role="cell">
                        <PeoplePopover value={mgrsOf(g)} canEdit={ed} align="start" label="Managers assigned" emptyText="Assign" onChange={(mgrs) => s.updateProjectMeta(g.id, { mgrs, mgr: mgrs[0] || null })} />
                      </div>
                      <div className="vt-c" role="cell">
                        <TimelinePopover start={g.start} end={g.end} canEdit={ed} onChange={(patch) => s.updateProjectMeta(g.id, patch)} />
                      </div>
                      <div className="vt-c" role="cell">
                        <button type="button" className="vt-chip vt-chip-btn num" onClick={(e) => { e.stopPropagation(); openProjectPage(g, 'tasks'); }}>
                          {tc} open
                        </button>
                      </div>
                      <div className="vt-c" role="cell">
                        <button type="button" className="vt-chip vt-chip-btn num" onClick={(e) => { e.stopPropagation(); openProjectPage(g, 'deliverables'); }}>
                          {totalD > 0 ? `${ds.live}/${totalD} live` : 'Add'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <EmptyTasks
              title={view === 'closed' ? 'No closed projects' : 'No ongoing projects yet'}
              text={s.manager ? 'Create a project to launch a unified hub with Chat, Tasks, Deliverables, and Files.' : 'When a line manager adds you to a project, it will appear right here.'}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ── Dedicated Standalone Project Page (v = 'projects', pr = <group_id>) ──
// Separate from the Project Chat room — linked cleanly to it via "Open Project Chat ->".
export function ProjectPage({ g, tab: initTab, pageId, openTaskId, onOpenTask }) {
  const s = useStore(), nav = useContext(Nav);
  const tab = ['content', 'tasks', 'deliverables', 'meetings', 'docs'].includes(initTab) ? initTab : 'content';
  const [showDetails, setShowDetails] = useState(false);
  const [openChecks, setOpenChecks] = useState(true);
  const [openBrief, setOpenBrief] = useState(false);
  const [openTasksSec, setOpenTasksSec] = useState(true);
  const [openDelivSec, setOpenDelivSec] = useState(true);
  const [newCheck, setNewCheck] = useState('');
  const [quickTask, setQuickTask] = useState('');
  const [infoDraft, setInfoDraft] = useState(g.info || '');
  const [agendasDraft, setAgendasDraft] = useState(g.agendas || '');
  const [creating, setCreating] = useState(false);
  const [comDrawer, setComDrawer] = useState(false);

  useEffect(() => {
    if (s.tasks === null) s.loadTasks();
    if (s.deliverables === null) s.loadDeliverables();
    if (s.pages === null) s.loadPages();
    s.loadInlineComments('project', g.id);
  }, [g.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setInfoDraft(g.info || '');
    setAgendasDraft(g.agendas || '');
  }, [g.id, g.info, g.agendas]);

  const canEditMeta = (s.manager || s.admin || g.lead === s.me || mgrsOf(g).includes(s.me)) && !g.closed;
  const checks = Array.isArray(g.checks) && g.checks.length > 0 ? g.checks : DEFAULT_STUDIO_CHECKS;
  const doneChecks = checks.filter((c) => c.done).length;

  const projTasks = useMemo(
    () => (s.tasks || []).filter((t) => !t.p && t.g === g.id),
    [s.tasks, g.id],
  );
  const openTasks = projTasks.filter((t) => t.status !== 'done');
  const projDelivs = useMemo(
    () => (s.deliverables || []).filter((d) => d.g === g.id),
    [s.deliverables, g.id],
  );
  const liveDelivs = projDelivs.filter((d) => d.live).length;
  const docsCount = (s.pages || []).filter((p) => p.g === g.id && p.scope !== 'meeting' && !p.p).length;
  const mtgCount = (s.pages || []).filter((p) => p.g === g.id && p.scope === 'meeting').length;
  const today = iso();

  const toggleCheck = (id) => {
    if (g.closed) return;
    const next = checks.map((c) => (c.id === id ? { ...c, done: !c.done } : c));
    s.saveProjectPage(g.id, { checks: next });
  };
  const addCheck = (e) => {
    e.preventDefault();
    if (!newCheck.trim() || g.closed) return;
    const next = [...checks, { id: `c_${Date.now()}`, text: newCheck.trim(), done: false }];
    setNewCheck('');
    s.saveProjectPage(g.id, { checks: next });
  };
  const removeCheck = (id) => {
    if (g.closed) return;
    const next = checks.filter((c) => c.id !== id);
    s.saveProjectPage(g.id, { checks: next });
  };
  const saveNotes = () => {
    if (g.closed) return;
    if (infoDraft !== (g.info || '') || agendasDraft !== (g.agendas || '')) {
      s.saveProjectPage(g.id, { info: infoDraft, agendas: agendasDraft });
      s.say('Project brief saved');
    }
  };
  const addQuickTask = async (e) => {
    e.preventDefault();
    if (!quickTask.trim() || g.closed) return;
    const t = quickTask.trim();
    setQuickTask('');
    await s.saveTask(null, { title: t, g: g.id, who: [s.me] });
  };

  const setTab = (next) => nav.go({ v: 'projects', pr: g.id, ...(next !== 'content' ? { tab: next } : {}) });

  const tabItems = [
    { id: 'content', label: 'Content' },
    { id: 'tasks', label: 'Tasks', count: openTasks.length },
    { id: 'deliverables', label: 'Deliverables & Influencers', count: projDelivs.length },
    { id: 'meetings', label: 'Meetings', count: mtgCount },
    { id: 'docs', label: 'Docs', count: docsCount },
  ];

  return (
    <div className="vt-screen">
      {/* Top Breadcrumb + Direct Link to Linked Project Chat */}
      <div className="vp-top vpr-top">
        <div className="vp-crumbs">
          <button type="button" className="vp-crumb" onClick={() => nav.go({ v: 'projects' })}>Projects</button>
          <span className="vp-sep">/</span>
          <span className="vp-crumb cur trunc">{g.name}</span>
          {g.closed && <span className="vt-dtag">CLOSED</span>}
        </div>
        <div className="vp-top-acts">
          {(() => {
            const openCom = groupThreads(s.getInlineComments('project', g.id)).filter((t) => !t.resolved).length;
            return (
              <button type="button" className={cx('vt-ctl', openCom > 0 && 'pick')} onClick={() => setComDrawer(true)}>
                <Icon n="chat-teardrop-text" /><span>Comments{openCom > 0 ? ` · ${openCom}` : ''}</span>
              </button>
            );
          })()}
          <button type="button" className={cx('vt-ctl', showDetails && 'on')} onClick={() => setShowDetails((x) => !x)}>
            <span>{showDetails ? 'Hide details' : 'View details'}</span>
          </button>
          <button type="button" className="btn" onClick={() => nav.go({ g: g.id })}>
            <Icon n="chat-teardrop-text" /><span>Open project chat</span>
          </button>
          {!g.closed && (
            <button type="button" className="btn orange" onClick={() => setCreating(true)}>
              <Icon n="plus" /><span>New task</span>
            </button>
          )}
        </div>
      </div>

      {/* Editorial Project Header + Collapsible Notion-style Details Panel (highlight any text to comment) */}
      <HighlightCommentLayer type="project" target={g.id} anchorPrefix="about" className="vpr-hero">
        <div className="vpr-hero-in">
          <div className="vpr-hero-main">
            <div className="vpr-kicker">
              <StagePopover value={g.stage || 'in_progress'} canEdit={canEditMeta} onChange={(stage) => s.updateProjectMeta(g.id, { stage })} />
              {g.client && <span className="vpr-dot">·</span>}
              {g.client && <span className="vpr-client">{g.client}</span>}
              {g.services?.length > 0 && <span className="vpr-dot">·</span>}
              {g.services?.length > 0 && <span className="vpr-svcs">{g.services.join(', ')}</span>}
              <InlineCommentPopover type="project" target={g.id} anchor="about" kind="section" quote={g.about || g.name} label="Project about" align="start" alwaysShow />
            </div>
            <h2>{g.name}</h2>
            {g.about && (
              <p className="vpr-about">
                <HighlightedText
                  text={g.about}
                  threads={groupThreads(s.getInlineComments('project', g.id))}
                  onSelect={() => setComDrawer(true)}
                />
              </p>
            )}
          </div>
          <div className="vpr-hero-stats">
            <div className="vpr-stat">
              <strong className="num">{openTasks.length}</strong>
              <span>open tasks</span>
            </div>
            <div className="vpr-stat">
              <strong className="num">{liveDelivs}/{projDelivs.length}</strong>
              <span>deliverables live</span>
            </div>
            <div className="vpr-stat">
              <strong className="num">{doneChecks}/{checks.length}</strong>
              <span>studio checks</span>
            </div>
          </div>
        </div>

        {showDetails && (
          <div className="vpr-details">
            <dl className="vpr-props">
              <dt>Project Lead</dt>
              <dd><SinglePersonPopover value={g.lead} canEdit={canEditMeta} label="Project lead" onChange={(lead) => s.updateProjectMeta(g.id, { lead })} /></dd>
              <dt>Managers assigned</dt>
              <dd><PeoplePopover value={mgrsOf(g)} canEdit={canEditMeta} align="start" label="Managers assigned" emptyText="Assign managers" onChange={(mgrs) => s.updateProjectMeta(g.id, { mgrs, mgr: mgrs[0] || null })} /></dd>
              <dt>Timeline</dt>
              <dd><TimelinePopover start={g.start} end={g.end} canEdit={canEditMeta} onChange={(patch) => s.updateProjectMeta(g.id, patch)} /></dd>
              <dt>Active team</dt>
              <dd className="vpr-faces">
                <Faces who={g.who.slice(0, 6).map((x) => s.person(x.e))} size={22} />
                <span className="num">{g.who.length} {g.who.length === 1 ? 'person' : 'people'}</span>
              </dd>
            </dl>
          </div>
        )}
      </HighlightCommentLayer>

      {/* Project Page Tabs */}
      <div className="vt-vbar" style={{ paddingLeft: 28, paddingRight: 28 }}>
        <GlidingTabs items={tabItems} value={tab} onChange={setTab} label={`${g.name} project tabs`} />
      </div>

      {/* Tab Body */}
      {tab === 'tasks' ? (
        <ProjectTasksTab g={g} openTaskId={openTaskId} onOpenTask={onOpenTask} />
      ) : tab === 'deliverables' ? (
        <DeliverablesTracker groupId={g.id} />
      ) : tab === 'meetings' ? (
        <ProjectPagesTab g={g} mode="meeting" pageId={pageId || null} onOpenPage={(pg) => nav.go({ v: 'projects', pr: g.id, tab: 'meetings', ...(pg ? { pg } : {}) })} onOpenTask={onOpenTask} />
      ) : tab === 'docs' ? (
        <ProjectPagesTab g={g} mode="project" pageId={pageId || null} onOpenPage={(pg) => nav.go({ v: 'projects', pr: g.id, tab: 'docs', ...(pg ? { pg } : {}) })} onOpenTask={onOpenTask} />
      ) : (
        <div className="vt-canvas vpr-content">
          <div className="vpr-content-in">
            {/* Toggle 1: Studio Checklist (matches Vernacular Notion project template) */}
            <section className="vpr-tog">
              <button type="button" className="vpr-tog-h" aria-expanded={openChecks} onClick={() => setOpenChecks((x) => !x)}>
                <Icon n="caret-right" className={cx('vpr-chev', openChecks && 'open')} />
                <strong className="vpr-green">Ensure all studio checklist items are ticked</strong>
                <span className="vpr-tog-meta num">{doneChecks} of {checks.length} done</span>
              </button>
              {openChecks && (
                <div className="vpr-tog-body">
                  <div className="vpr-checks">
                    {checks.map((c) => (
                      <div key={c.id} className={cx('vpr-ck-row', c.done && 'done')}>
                        <button type="button" className={cx('vt-ck', c.done && 'on')} aria-label={c.text} onClick={() => toggleCheck(c.id)}>
                          {c.done && <Icon n="check" />}
                        </button>
                        <span>{c.text}</span>
                        <InlineCommentPopover
                          type="project"
                          target={g.id}
                          anchor={`check:${c.id}`}
                          kind="checklist"
                          quote={c.text}
                          label="Checklist item"
                        />
                        {!g.closed && (
                          <button type="button" className="vt-com-del" aria-label="Remove item" onClick={() => removeCheck(c.id)}>
                            <Icon n="x" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {!g.closed && (
                    <form className="vt-qadd compact" onSubmit={addCheck} style={{ borderBottom: 0 }}>
                      <Icon n="plus" />
                      <input value={newCheck} placeholder="Add checklist item…" onChange={(e) => setNewCheck(e.target.value)} />
                      {newCheck.trim() && <button type="submit" className="btn dark">Add</button>}
                    </form>
                  )}
                </div>
              )}
            </section>

            {/* Toggle 2: Studio Info & Agendas */}
            <section className="vpr-tog">
              <div className="vpr-tog-bar">
                <button type="button" className="vpr-tog-h" aria-expanded={openBrief} onClick={() => setOpenBrief((x) => !x)}>
                  <Icon n="caret-right" className={cx('vpr-chev', openBrief && 'open')} />
                  <strong>Studio Info &amp; Agendas</strong>
                  <span className="vpr-tog-meta">{g.info || g.agendas ? 'Notes added' : 'Click to add brief & weekly agendas'}</span>
                </button>
                <InlineCommentPopover type="project" target={g.id} anchor="brief" kind="section" quote="Studio Info & Agendas" label="Studio Info & Agendas" alwaysShow />
              </div>
              {openBrief && (
                <HighlightCommentLayer type="project" target={g.id} anchorPrefix="brief" className="vpr-tog-body vpr-notes-grid">
                  <label>
                    <span>Studio info &amp; campaign brief</span>
                    <textarea className="vt-notes" rows={4} disabled={!!g.closed} placeholder="Key campaign objectives, client expectations, and studio guidelines…" value={infoDraft} onChange={(e) => setInfoDraft(e.target.value)} onBlur={saveNotes} />
                  </label>
                  <label>
                    <span>Weekly agendas &amp; milestones</span>
                    <textarea className="vt-notes" rows={4} disabled={!!g.closed} placeholder="Agenda items for client calls, shoot dates, and key milestones…" value={agendasDraft} onChange={(e) => setAgendasDraft(e.target.value)} onBlur={saveNotes} />
                  </label>
                </HighlightCommentLayer>
              )}
            </section>

            {/* Toggle 3: Embedded Project Tasks */}
            <section className="vpr-tog">
              <div className="vpr-tog-bar">
                <button type="button" className="vpr-tog-h" aria-expanded={openTasksSec} onClick={() => setOpenTasksSec((x) => !x)}>
                  <Icon n="caret-right" className={cx('vpr-chev', openTasksSec && 'open')} />
                  <strong className="vpr-green">All Project Tasks</strong>
                  <span className="vpr-tog-meta num">{openTasks.length} open</span>
                </button>
                <button type="button" className="vt-ctl" onClick={() => setTab('tasks')}>Full Tasks board →</button>
              </div>
              {openTasksSec && (
                <div className="vpr-tog-body">
                  {openTasks.length > 0 ? (
                    <div className="vhq-list">
                      {openTasks.slice(0, 8).map((t) => {
                        const late = !!t.due && t.due < today;
                        return (
                          <div key={t.id} className="vhq-row" onClick={() => onOpenTask(t.id)}>
                            <button type="button" className="vt-ck" aria-label={`Mark ${t.title} done`} onClick={(e) => { e.stopPropagation(); s.saveTask(t.id, { status: 'done' }); }} />
                            <span className="trunc vhq-row-t">{t.title}</span>
                            {t.who?.length > 0 && <Faces who={t.who.slice(0, 2).map((e) => s.person(e))} size={20} />}
                            <StatusMark status={t.status} size={7} />
                            {t.due && <small className={cx('num', late && 'late')}>{formatDue(t.due, t.due_time)}</small>}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="vhq-quiet">No open tasks under {g.name} yet.</p>
                  )}
                  {!g.closed && (
                    <form className="vt-qadd compact" onSubmit={addQuickTask} style={{ borderBottom: 0 }}>
                      <Icon n="plus" />
                      <input value={quickTask} placeholder={`Quick-add task to ${g.name}…`} onChange={(e) => setQuickTask(e.target.value)} />
                      {quickTask.trim() && <button type="submit" className="btn dark">Add</button>}
                    </form>
                  )}
                </div>
              )}
            </section>

            {/* Toggle 4: Embedded Influencers & Deliverables In Progress */}
            <section className="vpr-tog">
              <div className="vpr-tog-bar">
                <button type="button" className="vpr-tog-h" aria-expanded={openDelivSec} onClick={() => setOpenDelivSec((x) => !x)}>
                  <Icon n="caret-right" className={cx('vpr-chev', openDelivSec && 'open')} />
                  <strong>Deliverables &amp; Influencers In Progress</strong>
                  <span className="vpr-tog-meta num">{liveDelivs}/{projDelivs.length} live</span>
                </button>
                <button type="button" className="vt-ctl" onClick={() => setTab('deliverables')}>Full screen →</button>
              </div>
              {openDelivSec && (
                <div className="vpr-deliv-embed">
                  <DeliverablesTracker groupId={g.id} />
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {creating && <NewTaskDialog initial={{ g: g.id, who: [s.me] }} onClose={() => setCreating(false)} onCreated={(t) => onOpenTask(t.id)} />}
      {comDrawer && <InlineCommentsDrawer type="project" target={g.id} title={`${g.name} · Comments`} onClose={() => setComDrawer(false)} />}
    </div>
  );
}

// ── Compact Project Chat Link Bar (shown on Project Chat so Chat & Project Page link cleanly) ──
export function ProjectHubBar({ g }) {
  const s = useStore(), nav = useContext(Nav);
  const canEdit = (s.manager || s.admin || g.lead === s.me) && !g.closed;
  const openTasks = s.tasks ? s.tasks.filter((t) => !t.p && t.g === g.id && t.status !== 'done').length : (g.open_tasks || 0);
  const openDelivs = s.deliverables ? s.deliverables.filter((d) => d.g === g.id && !d.live).length : (g.deliv_open || 0);

  return (
    <div className="vt-hub-bar vpr-chat-bar">
      <div className="vpr-chat-links">
        <button type="button" className="vt-ctl pick" onClick={() => nav.go({ v: 'projects', pr: g.id })}>
          <Icon n="squares-four" /><span>Open project page</span>
        </button>
        <button type="button" className="vt-ctl" onClick={() => nav.go({ v: 'projects', pr: g.id, tab: 'tasks' })}>
          <span>Tasks</span>{openTasks > 0 && <em className="num">{openTasks}</em>}
        </button>
        <button type="button" className="vt-ctl" onClick={() => nav.go({ v: 'projects', pr: g.id, tab: 'deliverables' })}>
          <span>Deliverables</span>{openDelivs > 0 && <em className="num">{openDelivs}</em>}
        </button>
        <button type="button" className="vt-ctl" onClick={() => nav.go({ v: 'projects', pr: g.id, tab: 'meetings' })}>
          <span>Meetings</span>
        </button>
        <button type="button" className="vt-ctl" onClick={() => nav.go({ v: 'projects', pr: g.id, tab: 'docs' })}>
          <span>Docs</span>
        </button>
      </div>
      <div className="vt-hub-meta">
        <StagePopover value={g.stage || 'in_progress'} canEdit={canEdit} onChange={(stage) => s.updateProjectMeta(g.id, { stage })} />
        {g.lead && <SinglePersonPopover value={g.lead} canEdit={canEdit} label="Lead" onChange={(lead) => s.updateProjectMeta(g.id, { lead })} />}
      </div>
    </div>
  );
}

// ── Project-Scoped Tasks Tab inside any Project Hub ──
export function ProjectTasksTab({ g, openTaskId, onOpenTask }) {
  const s = useStore();
  const [view, setView] = useState('all'); // all | board | done
  const [groupBy, setGroupBy] = useState('none');
  const [sortBy, setSortBy] = useState('due');
  const [pri, setPri] = useState('');
  const [fields, setFields] = useState([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => { if (s.tasks === null) s.loadTasks(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const all = s.tasks || [];
  const projRoots = useMemo(() => all.filter((t) => !t.p && t.g === g.id), [all, g.id]);
  const openCount = projRoots.filter((t) => t.status !== 'done').length;
  const doneCount = projRoots.filter((t) => t.status === 'done').length;

  const shown = useMemo(() => {
    return projRoots.filter((t) => {
      if (pri && t.priority !== pri) return false;
      if (view === 'done') return t.status === 'done';
      if (view === 'all') return t.status !== 'done';
      return true;
    }).sort((a, b) => {
      if (sortBy === 'due') {
        if (!!a.due !== !!b.due) return a.due ? -1 : 1;
        if (a.due !== b.due) return (a.due || '').localeCompare(b.due || '');
      }
      return new Date(b.upd || b.at) - new Date(a.upd || a.at);
    });
  }, [projRoots, view, pri, sortBy]);

  const defaults = { g: g.id, who: [s.me], ...(pri && { priority: pri }) };
  const tabs = [
    { id: 'all', label: 'Table', count: openCount },
    { id: 'board', label: 'Board' },
    { id: 'done', label: 'Done', count: doneCount },
  ];

  return (
    <div className="vt-screen">
      <div className="vt-vbar">
        <GlidingTabs items={tabs} value={view} onChange={setView} label={`${g.name} tasks`} />
        <div className="vt-ctls">
          {view !== 'board' && (
            <ViewControlPopover label="Group" value={groupBy} defaultValue="none" onChange={setGroupBy}
              options={[{ value: 'none', label: 'No grouping' }, { value: 'status', label: 'Status' }, { value: 'assignee', label: 'Assignee' }, { value: 'priority', label: 'Priority' }]} />
          )}
          <ViewControlPopover label="Priority" value={pri} defaultValue="" onChange={setPri}
            options={[{ value: '', label: 'Any priority' }, ...PRIORITIES.map((p) => ({ value: p.id, label: p.label, dot: p.color }))]} />
          {view !== 'board' && <FieldsPopover value={fields} onChange={setFields} />}
          {!g.closed && (
            <button type="button" className="btn orange vt-sm-cta" onClick={() => setCreating(true)}>
              <Icon n="plus" /><span>Add task</span>
            </button>
          )}
        </div>
      </div>

      <div className="vt-canvas">
        {s.tasks === null ? <p className="sysl" style={{ padding: 24 }}>Loading tasks…</p>
          : view === 'board' ? (
            <TaskBoard tasks={shown} defaults={defaults} openTaskId={openTaskId} onOpen={onOpenTask} />
          ) : (
            <TaskGrid
              tasks={shown}
              allTasks={all}
              groupBy={groupBy}
              sortBy={sortBy}
              onSort={setSortBy}
              density="comfortable"
              openTaskId={openTaskId}
              focusIdx={-1}
              defaults={defaults}
              onOpen={onOpenTask}
              showProject={false}
              fields={fields}
            />
          )}
        {s.tasks !== null && !shown.length && view === 'done' && (
          <EmptyTasks title="No completed tasks yet" text={`Finished tasks for ${g.name} will show up here.`} />
        )}
      </div>

      {creating && <NewTaskDialog initial={defaults} onClose={() => setCreating(false)} onCreated={(t) => onOpenTask(t.id)} />}
    </div>
  );
}
