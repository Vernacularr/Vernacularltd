// Airtable + Notion + Linear-grade Tasks, Office Desks, Subtasks, Accountability, and Automations.
// Follows Vernacular DESIGN.md (Studio Dark header, flat white sheet grid, 1.5px black header rule,
// geometric status squares, origin-aware Base UI popovers, right-hand overlay Side Peek).
import { Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Av, Faces, Icon, Rich, Steps, Time, WsIllo, addDays, cx, dayName, iso, useStore } from './kit.jsx';
import { HoldButton, useSlideIndicator } from '../BrandArt.jsx';
import { Nav } from './nav.js';
import {
  DESK_TAGS, DueDatePopover, FieldsPopover, MessageRemindPanel, PRIORITIES, PRI_MAP, PeoplePopover,
  PriorityBars, PriorityPopover, ProjectPopover, STATUSES, STATUS_MAP, StatusMark, StatusPopover,
  ViewControlPopover, computeLagosRemindIso, formatDue, formatRemindShort, remindLabel, remindWhoLabel, shortDate,
} from './TaskCells.jsx';
import AutomationsDrawer from './Automations.jsx';
import { InlineCommentsDrawer, groupThreads } from './InlineComments.jsx';
import { buildGcalUrl } from './ScheduleHoller.jsx';

const FIELDS_KEY = 'vws-task-fields';
const CUSTOM_TAGS_KEY = 'vws-custom-desk-tags';
const DESK_TAG_MAP = Object.fromEntries(DESK_TAGS);

function deskTagLabel(raw) {
  const k = String(raw || '').trim().toLowerCase();
  if (!k) return '';
  if (DESK_TAG_MAP[k]) return DESK_TAG_MAP[k];
  if (k.length <= 2) return k.toUpperCase();
  return k.charAt(0).toUpperCase() + k.slice(1);
}

function readCustomTags() {
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOM_TAGS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch {
    return [];
  }
}

function saveCustomTag(tag) {
  const k = String(tag || '').trim().toLowerCase().slice(0, 24);
  if (!k) return;
  try {
    const cur = readCustomTags();
    if (!cur.includes(k)) localStorage.setItem(CUSTOM_TAGS_KEY, JSON.stringify([...cur, k]));
  } catch { /* ignore */ }
}

function DeskTagsControl({ value = [], onChange }) {
  const s = useStore();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [customs, setCustoms] = useState(readCustomTags);

  const allTags = useMemo(() => {
    const map = new Map(DESK_TAGS.map(([k, l]) => [k, l]));
    for (const tk of (s.tasks || [])) {
      for (const tg of (tk.tags || [])) {
        const k = String(tg || '').trim().toLowerCase();
        if (k && !map.has(k)) map.set(k, deskTagLabel(k));
      }
    }
    for (const tg of [...customs, ...(value || [])]) {
      const k = String(tg || '').trim().toLowerCase();
      if (k && !map.has(k)) map.set(k, deskTagLabel(k));
    }
    return [...map.entries()];
  }, [s.tasks, customs, value]);

  const toggle = (k) => {
    const next = value.includes(k) ? value.filter((x) => x !== k) : [...value, k];
    onChange(next);
  };

  const commitNew = () => {
    const clean = draft.trim().toLowerCase().slice(0, 24);
    setDraft('');
    setAdding(false);
    if (!clean) return;
    saveCustomTag(clean);
    setCustoms((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    if (!value.includes(clean)) onChange([...value, clean]);
  };

  return (
    <div className="vt-tags-dd">
      {allTags.map(([k, l]) => (
        <button key={k} type="button" className={cx('vt-tag-tog', value.includes(k) && 'on')} onClick={() => toggle(k)}>
          {l}
        </button>
      ))}
      {adding ? (
        <span className="vt-tag-new">
          <input
            autoFocus
            maxLength={24}
            placeholder="Tag name…"
            aria-label="New desk tag name"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitNew}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commitNew(); }
              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(''); setAdding(false); }
            }}
          />
        </span>
      ) : (
        <button type="button" className="vt-tag-add" onClick={() => setAdding(true)}>
          <Icon n="plus" /><span>New tag</span>
        </button>
      )}
    </div>
  );
}
function useTaskFields() {
  const [fields, setFields] = useState(() => {
    try { const raw = JSON.parse(localStorage.getItem(FIELDS_KEY) || '[]'); return Array.isArray(raw) ? raw : []; } catch { return []; }
  });
  const update = (next) => {
    setFields(next);
    try { localStorage.setItem(FIELDS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  return [fields, update];
}

function sheetGridStyle(showProject, fields) {
  const cols = ['minmax(260px,1fr)'];
  let minW = 860;
  if (fields.includes('desc')) { cols.push('210px'); minW += 210; }
  cols.push('132px', '98px', '168px', '142px');
  if (fields.includes('inf')) { cols.push('136px'); minW += 136; }
  if (showProject) cols.push('146px'); else minW -= 140;
  if (fields.includes('edited')) { cols.push('140px'); minW += 140; }
  if (fields.includes('track')) { cols.push('128px'); minW += 128; }
  return { '--vt-cols': cols.join(' '), minWidth: `${minW}px` };
}

function formatRemindWhen(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  const datePart = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
  const timePart = d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' }).replace(/\s?[ap]m/i, (x) => x.trim().toLowerCase());
  return `${datePart}, ${timePart}`;
}

const DAYS_OF_WEEK = [[1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday'], [7, 'Sunday']];
const PRI_RANK = { high: 0, medium: 1, low: 2 };
const STATUS_RANK = Object.fromEntries(STATUSES.map((s, i) => [s.id, i]));

const isOverdue = (t, today) => t.status !== 'done' && !!t.due && t.due < today;
const isNext7 = (t, today) => t.status !== 'done' && !!t.due && t.due >= today && t.due <= addDays(today, 7);
const isTriage = (t) => t.status !== 'done' && (!t.who?.length || !t.due);
const isStale = (t) => t.status !== 'done' && (Date.now() - new Date(t.upd || t.at).getTime()) > 7 * 864e5;

function sortTasks(list, sortBy) {
  return [...list].sort((a, b) => {
    if (sortBy === 'due') {
      if (!!a.due !== !!b.due) return a.due ? -1 : 1;
      if (a.due !== b.due) return (a.due || '').localeCompare(b.due || '');
    } else if (sortBy === 'priority') {
      const d = (PRI_RANK[a.priority] ?? 1) - (PRI_RANK[b.priority] ?? 1);
      if (d) return d;
    } else if (sortBy === 'status') {
      const d = (STATUS_RANK[a.status] ?? 0) - (STATUS_RANK[b.status] ?? 0);
      if (d) return d;
    } else if (sortBy === 'title') {
      return a.title.localeCompare(b.title);
    } else if (sortBy === 'updated') {
      return new Date(b.upd || b.at) - new Date(a.upd || a.at);
    }
    return new Date(b.at) - new Date(a.at);
  });
}

// ── Inline Quick-Add Row inside the Sheet or Kanban ──
function QuickAddRow({ defaults = {}, placeholder = 'New task…', onAdded, compact = false }) {
  const s = useStore();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const v = title.trim();
    if (!v || busy) return;
    setBusy(true);
    const out = await s.saveTask(null, { title: v, ...defaults });
    setBusy(false);
    if (out) { setTitle(''); onAdded?.(out); }
  };
  return (
    <form className={cx('vt-qadd', compact && 'compact')} onSubmit={submit}>
      <Icon n="plus" />
      <input value={title} maxLength={200} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setTitle(e.target.value)} />
      {title.trim() && <button className="btn dark" disabled={busy}>{busy ? 'Adding…' : 'Add'}</button>}
    </form>
  );
}

// ── One Spreadsheet Row (with inline subtask expansion + inline Base UI cell popovers) ──
function SheetRow({ t, selected, focused, expanded, onToggleExpand, onOpen, depth = 0, showProject = true, fields = [], deskMode = false, parentTask = null }) {
  const s = useStore(), today = iso(), late = isOverdue(t, today), done = t.status === 'done';
  const hasSubs = t.sub_total > 0;
  const isInformedOnly = deskMode && !t.who?.includes(s.me) && t.inf?.includes(s.me);
  const toggleDone = (e) => { e.stopPropagation(); s.saveTask(t.id, { status: done ? 'in_progress' : 'done' }); };

  return (
    <div
      className={cx('vt-row', done && 'is-done', late && 'is-late', selected && 'is-open', focused && 'is-focus', depth > 0 && 'is-sub')}
      style={depth > 0 ? { '--depth': depth } : undefined}
      role="row"
      tabIndex={-1}
      onClick={() => onOpen(t.id)}
    >
      <div className="vt-c vt-c-task" role="cell">
        <span className="vt-indent">
          {depth > 0 && <span className="vt-branch" aria-hidden="true" />}
          {hasSubs ? (
            <button
              type="button"
              className={cx('vt-exp', expanded && 'open')}
              aria-label={expanded ? 'Collapse subtasks' : 'Expand subtasks'}
              onClick={(e) => { e.stopPropagation(); onToggleExpand(t.id); }}
            >
              <Icon n="caret-right" />
            </button>
          ) : (
            <span className="vt-exp-sp" aria-hidden="true" />
          )}
        </span>
        <button
          type="button"
          className={cx('vt-ck', done && 'on')}
          aria-label={done ? `Reopen ${t.title}` : `Mark ${t.title} done`}
          onClick={toggleDone}
        >
          {done && <Icon n="check" />}
        </button>
        <div className="vt-title-wrap">
          <span className="vt-title trunc">{t.title}</span>
          {deskMode && t.p && depth === 0 && (
            <span className="vt-chip vt-sub-of" title={parentTask ? `Subtask of ${parentTask.title}` : 'Subtask'}>
              ↳ {parentTask ? parentTask.title.slice(0, 26) : 'Subtask'}
            </span>
          )}
          {isInformedOnly && <span className="vt-chip vt-inf-tag" title="You are tagged as Informed on this task">Informed</span>}
          {hasSubs && <span className="vt-chip num" title={`${t.sub_done} of ${t.sub_total} subtasks done`}>{t.sub_done}/{t.sub_total}</span>}
          {t.comments > 0 && (
            <button type="button" className="vt-chip vt-chip-btn num" title={`${t.comments} comments — click to reply`} onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>
              <Icon n="chat-teardrop-text" />{t.comments}
            </button>
          )}
          {t.ext > 0 && <span className="vt-chip warn num" title={`${t.ext} deadline extensions`}>{t.ext} ext</span>}
          {t.tags?.map((tg) => <span key={tg} className="vt-dtag">{deskTagLabel(tg)}</span>)}
        </div>
        <button type="button" className="vt-open-cue" aria-label={`Open ${t.title}`} onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>
          Open
        </button>
      </div>

      {fields.includes('desc') && (
        <div className="vt-c vt-c-desc" role="cell">
          <span className="vt-muted-cell trunc">{t.desc || '—'}</span>
        </div>
      )}

      <div className="vt-c vt-c-status" role="cell">
        <StatusPopover value={t.status} onChange={(st) => s.saveTask(t.id, { status: st })} />
      </div>

      <div className="vt-c vt-c-pri" role="cell">
        <PriorityPopover value={t.priority} onChange={(pr) => s.saveTask(t.id, { priority: pr })} />
      </div>

      <div className="vt-c vt-c-due" role="cell">
        <DueDatePopover
          value={t.due}
          dueTime={t.due_time}
          remind={t.remind}
          overdue={late}
          daysLate={t.days_late}
          extWhy={t.ext_why}
          onChange={(patch) => s.saveTask(t.id, patch)}
        />
      </div>

      <div className="vt-c vt-c-who" role="cell">
        <PeoplePopover value={t.who || []} label="Responsible" onChange={(who) => s.saveTask(t.id, { who })} />
      </div>

      {fields.includes('inf') && (
        <div className="vt-c vt-c-inf" role="cell">
          <PeoplePopover value={t.inf || []} label="Informed" emptyText="—" onChange={(inf) => s.saveTask(t.id, { inf })} />
        </div>
      )}

      {showProject && (
        <div className="vt-c vt-c-proj" role="cell">
          <ProjectPopover value={t.g} onChange={(g) => s.saveTask(t.id, { g })} />
        </div>
      )}

      {fields.includes('edited') && (
        <div className="vt-c vt-c-ed" role="cell">
          <span className="vt-muted-cell trunc">{dayName(t.upd || t.at)}{t.upd_by ? ` · ${s.first(t.upd_by)}` : ''}</span>
        </div>
      )}

      {fields.includes('track') && (
        <div className="vt-c vt-c-trk num" role="cell">
          {done && t.on_time === true ? <span className="vt-trk ok">On time</span>
            : done && t.on_time === false ? <span className="vt-trk late">{t.days_late}d late</span>
              : !done && late ? <span className="vt-trk late">{t.days_late}d overdue</span>
                : t.ext > 0 ? <span className="vt-trk warn">{t.ext} ext</span>
                  : <span className="vt-muted-cell">—</span>}
        </div>
      )}
    </div>
  );
}

// ── Full-bleed Airtable/Notion Sheet Grid (with Group By + Inline Subtasks + Keyboard J/K) ──
export function TaskGrid({ tasks, allTasks, groupBy, sortBy, onSort, density, openTaskId, focusIdx, defaults, onOpen, showProject = true, fields = [], deskMode = false }) {
  const s = useStore();
  const [collapsed, setCollapsed] = useState({});
  const [expanded, setExpanded] = useState({});
  const toggleGroup = (k) => setCollapsed((c) => ({ ...c, [k]: !c[k] }));
  const toggleSub = (id) => setExpanded((e) => ({ ...e, [id]: !e[id] }));

  const groups = useMemo(() => {
    if (!groupBy || groupBy === 'none') return [{ key: 'all', label: null, dot: null, items: tasks, addDefaults: defaults }];
    if (groupBy === 'status') {
      return STATUSES.map((st) => ({
        key: st.id, label: st.label, dot: st.color, hollow: st.hollow,
        items: tasks.filter((t) => t.status === st.id),
        addDefaults: { ...defaults, status: st.id },
      })).filter((g) => g.items.length > 0 || g.key !== 'done');
    }
    if (groupBy === 'priority') {
      return PRIORITIES.map((pr) => ({
        key: pr.id, label: `${pr.label} priority`, dot: pr.color,
        items: tasks.filter((t) => t.priority === pr.id),
        addDefaults: { ...defaults, priority: pr.id },
      }));
    }
    if (groupBy === 'project') {
      const map = new Map();
      for (const t of tasks) {
        const k = t.g || '_personal';
        if (!map.has(k)) map.set(k, { key: k, label: t.g && s.groups[t.g] ? s.groups[t.g].name : 'Personal', dot: t.g ? '#F75115' : '#8C887F', items: [], addDefaults: { ...defaults, g: t.g || null } });
        map.get(k).items.push(t);
      }
      return [...map.values()];
    }
    if (groupBy === 'assignee') {
      const map = new Map();
      for (const p of s.team) map.set(p.e, { key: p.e, label: p.name, person: p, items: [], addDefaults: { ...defaults, who: [p.e] } });
      map.set('_un', { key: '_un', label: 'Unassigned', dot: '#8C887F', items: [], addDefaults: { ...defaults, who: [] } });
      for (const t of tasks) {
        if (!t.who?.length) map.get('_un').items.push(t);
        else t.who.forEach((e) => { if (!map.has(e)) map.set(e, { key: e, label: s.person(e).name, person: s.person(e), items: [], addDefaults: { ...defaults, who: [e] } }); map.get(e).items.push(t); });
      }
      return [...map.values()].filter((g) => g.items.length > 0);
    }
    return [{ key: 'all', label: null, items: tasks, addDefaults: defaults }];
  }, [tasks, groupBy, defaults, s]);

  const sortHead = (key, label, cls) => (
    <button type="button" className={cx('vt-th', cls, sortBy === key && 'on')} onClick={() => onSort(key)}>
      <span>{label}</span>
      {sortBy === key && <Icon n="caret-down" className="vt-sort-ic" />}
    </button>
  );

  let rowCursor = 0;
  const renderTree = (t, depth = 0) => {
    const idx = depth === 0 ? rowCursor++ : -1;
    const isExp = !!expanded[t.id];
    const children = isExp ? allTasks.filter((x) => x.p === t.id) : [];
    const parentTask = depth === 0 && t.p ? allTasks.find((x) => x.id === t.p) : null;
    return (
      <Fragment key={t.id}>
        <SheetRow
          t={t}
          depth={depth}
          selected={openTaskId === t.id}
          focused={idx >= 0 && idx === focusIdx}
          expanded={isExp}
          onToggleExpand={toggleSub}
          onOpen={onOpen}
          showProject={showProject}
          fields={fields}
          deskMode={deskMode}
          parentTask={parentTask}
        />
        {isExp && children.map((ch) => renderTree(ch, depth + 1))}
        {isExp && (
          <div className="vt-sub-inline" style={{ '--depth': depth + 1 }}>
            <QuickAddRow compact defaults={{ p: t.id, g: t.g || null, who: t.who?.length ? t.who : [s.me], priority: t.priority }} placeholder={`Add subtask to “${t.title.slice(0, 32)}”…`} />
          </div>
        )}
      </Fragment>
    );
  };

  return (
    <div className={cx('vt-sheet', `d-${density}`, !showProject && 'no-proj')} style={sheetGridStyle(showProject, fields)} role="table" aria-label="Tasks table">
      <div className="vt-thead" role="row">
        {sortHead('title', 'Task', 'vt-c-task')}
        {fields.includes('desc') && <div className="vt-th vt-c-desc">Description</div>}
        {sortHead('status', 'Status', 'vt-c-status')}
        {sortHead('priority', 'Priority', 'vt-c-pri')}
        {sortHead('due', 'Due date', 'vt-c-due')}
        <div className="vt-th vt-c-who">Responsible</div>
        {fields.includes('inf') && <div className="vt-th vt-c-inf">Informed</div>}
        {showProject && <div className="vt-th vt-c-proj">Project</div>}
        {fields.includes('edited') && sortHead('updated', 'Last edited', 'vt-c-ed')}
        {fields.includes('track') && <div className="vt-th vt-c-trk">Track</div>}
      </div>

      <div className="vt-tbody">
        {groups.map((grp) => {
          const isShut = !!collapsed[grp.key];
          return (
            <div key={grp.key} className="vt-grp">
              {grp.label && (
                <div className="vt-gh">
                  <button type="button" className="vt-gh-btn" onClick={() => toggleGroup(grp.key)} aria-expanded={!isShut}>
                    <Icon n="caret-right" className={cx('vt-gchv', !isShut && 'open')} />
                    {grp.person ? <Av p={grp.person} size={18} status={false} /> : grp.dot && <span className={cx('vt-sq', grp.hollow && 'hollow')} style={{ '--sqc': grp.dot, width: 8, height: 8 }} />}
                    <strong>{grp.label}</strong>
                    <span className="num">{grp.items.length}</span>
                  </button>
                </div>
              )}
              {!isShut && (
                <>
                  {grp.items.map((t) => renderTree(t, 0))}
                  <QuickAddRow defaults={grp.addDefaults} placeholder={grp.label ? `Add to ${grp.label}…` : 'Add a task and press Enter…'} />
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Tactile Airtable/Linear Kanban Board ──
export function TaskBoard({ tasks, defaults, openTaskId, onOpen }) {
  const s = useStore(), today = iso();
  const [dragId, setDragId] = useState(null), [overCol, setOverCol] = useState(null);
  const dropOn = (status) => {
    setOverCol(null);
    if (!dragId) return;
    const t = tasks.find((x) => x.id === dragId);
    setDragId(null);
    if (t && t.status !== status) s.saveTask(t.id, { status });
  };
  return (
    <div className="vt-board">
      {STATUSES.map((st) => {
        const col = tasks.filter((t) => t.status === st.id);
        return (
          <section
            key={st.id}
            className={cx('vt-col', overCol === st.id && 'over')}
            onDragOver={(e) => { e.preventDefault(); setOverCol(st.id); }}
            onDragLeave={() => setOverCol((c) => (c === st.id ? null : c))}
            onDrop={(e) => { e.preventDefault(); dropOn(st.id); }}
          >
            <header className="vt-col-h">
              <StatusMark status={st.id} />
              <strong>{st.label}</strong>
              <span className="num">{col.length}</span>
            </header>
            <div className="vt-cards">
              {col.map((t) => {
                const late = isOverdue(t, today), g = t.g && s.groups[t.g];
                return (
                  <article
                    key={t.id}
                    className={cx('vt-card', dragId === t.id && 'dragging', openTaskId === t.id && 'is-open', late && 'late')}
                    draggable
                    onDragStart={() => setDragId(t.id)}
                    onDragEnd={() => { setDragId(null); setOverCol(null); }}
                    onClick={() => onOpen(t.id)}
                  >
                    <div className="vt-card-top">
                      {g ? <span className="vt-card-g trunc">{g.name}</span> : <span className="vt-card-g">Personal</span>}
                      <PriorityBars priority={t.priority} />
                    </div>
                    <h4>{t.title}</h4>
                    <div className="vt-card-f">
                      {t.due && (
                        <span className={cx('vt-card-due num', late && 'late')}>
                          {formatDue(t.due, t.due_time)}
                          {t.remind && t.remind !== 'none' && <Icon n="bell" className="vt-rem-ic" />}
                        </span>
                      )}
                      {t.sub_total > 0 && <span className="vt-chip num">{t.sub_done}/{t.sub_total}</span>}
                      {t.comments > 0 && <span className="vt-chip num"><Icon n="chat-teardrop-text" />{t.comments}</span>}
                      {t.ext > 0 && <span className="vt-chip warn num">{t.ext} ext</span>}
                      {t.who?.length > 0 && <span className="vt-card-av"><Faces who={t.who.slice(0, 2).map((e) => s.person(e))} size={20} /></span>}
                    </div>
                  </article>
                );
              })}
              <QuickAddRow compact defaults={{ ...defaults, status: st.id }} placeholder="Add task…" />
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ── Notion-Style Task Comment Composer with live @Mentions + @Date Reminders ──
function TaskCommentComposer({ taskId }) {
  const s = useStore();
  const [text, setText] = useState('');
  const [rems, setRems] = useState([]); // [{ id, remind_at, label }]
  const [busy, setBusy] = useState(false);
  const [atStart, setAtStart] = useState(-1);
  const [atQuery, setAtQuery] = useState('');
  const [customCal, setCustomCal] = useState(false);
  const [selIdx, setSelIdx] = useState(0);
  const inpRef = useRef(null);

  const today = iso();
  const quickDates = useMemo(() => {
    const inOneHour = new Date(Date.now() + 3600e3).toISOString();
    return [
      { kind: 'date', id: 'rem-1h', title: 'In 1 hour', sub: 'Today · Workspace & email', remind_at: inOneHour, label: 'In 1 hour', tag: '@In 1 hour' },
      { kind: 'date', id: 'rem-tom', title: 'Tomorrow (9:00 am)', sub: new Date(`${addDays(today, 1)}T12:00:00+01:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), remind_at: computeLagosRemindIso(addDays(today, 1), null, 'on_day'), label: 'Tomorrow, 9:00 am', tag: '@Tomorrow 9:00 am' },
      { kind: 'date', id: 'rem-1w', title: 'Next week (9:00 am)', sub: shortDate(addDays(today, 7)), remind_at: computeLagosRemindIso(addDays(today, 7), null, 'on_day'), label: `${shortDate(addDays(today, 7))}, 9:00 am`, tag: `@${shortDate(addDays(today, 7))} 9:00 am` },
      { kind: 'custom', id: 'rem-custom', title: 'Custom date & time…', sub: 'Choose exact date, time & when to remind' },
    ];
  }, [today]);

  const ql = atQuery.trim().toLowerCase();
  const matchedDates = atStart >= 0
    ? quickDates.filter((d) => !ql || `${d.title} ${d.sub} remind date today tomorrow week`.toLowerCase().includes(ql))
    : [];
  const matchedPeople = atStart >= 0
    ? s.team.filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.e.toLowerCase().includes(ql)).slice(0, 6)
    : [];
  const menuItems = [...matchedDates, ...matchedPeople.map((p) => ({ kind: 'person', id: p.e, p }))];
  const activeIdx = Math.min(selIdx, Math.max(0, menuItems.length - 1));

  const syncAt = (val, pos) => {
    const before = val.slice(0, pos);
    const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(before);
    if (m) {
      setAtStart(pos - m[1].length - 1);
      setAtQuery(m[1]);
      setSelIdx(0);
    } else {
      setAtStart(-1);
      setAtQuery('');
      setCustomCal(false);
    }
  };

  const replaceAt = (replacement) => {
    const el = inpRef.current;
    const end = el ? el.selectionStart : text.length;
    const start = atStart >= 0 ? atStart : text.length;
    const next = `${text.slice(0, start)}${replacement} ${text.slice(end)}`;
    setText(next);
    setAtStart(-1);
    setAtQuery('');
    setCustomCal(false);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const caret = start + replacement.length + 1;
      el.setSelectionRange(caret, caret);
    });
  };

  const pickItem = (it) => {
    if (!it) return;
    if (it.kind === 'person') {
      replaceAt(`@${it.p.name}`);
    } else if (it.kind === 'custom') {
      setCustomCal(true);
    } else if (it.kind === 'date') {
      setRems((list) => [...list, { id: Math.random(), remind_at: it.remind_at, label: it.label, recipients: [s.me] }]);
      replaceAt(it.tag);
    }
  };

  const pickCustomRemind = ({ remind_at, label, recipients }) => {
    const lbl = label || formatRemindShort(remind_at);
    if (remind_at) setRems((list) => [...list, { id: Math.random(), remind_at, label: lbl, recipients: recipients?.length ? recipients : [s.me] }]);
    replaceAt(`@${lbl}`);
  };

  const triggerAtBtn = () => {
    const el = inpRef.current;
    const pos = el ? el.selectionStart : text.length;
    const pad = pos > 0 && !/\s$/.test(text.slice(0, pos)) ? ' ' : '';
    const next = `${text.slice(0, pos)}${pad}@${text.slice(pos)}`;
    const newPos = pos + pad.length + 1;
    setText(next);
    setAtStart(newPos - 1);
    setAtQuery('');
    setCustomCal(false);
    setSelIdx(0);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(newPos, newPos); });
  };

  const onKeyDown = (e) => {
    if (atStart >= 0 && !customCal && menuItems.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelIdx((i) => (i + 1) % menuItems.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSelIdx((i) => (i - 1 + menuItems.length) % menuItems.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickItem(menuItems[activeIdx]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAtStart(-1); setCustomCal(false); return; }
    }
    if (customCal && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setCustomCal(false); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const out = await s.commentTask(taskId, text, rems.map(({ remind_at, label, recipients }) => ({ remind_at, label, ...(recipients?.length ? { recipients } : {}) })));
    setBusy(false);
    if (out) {
      setText('');
      setRems([]);
      setAtStart(-1);
      setCustomCal(false);
    }
  };

  return (
    <div className="vt-com-box">
      {atStart >= 0 && (
        <div className="vt-at-pop" role="listbox" aria-label="Mention person or set reminder">
          {customCal ? (
            <MessageRemindPanel
              members={s.team}
              showNote={false}
              submitLabel="Add reminder"
              onSubmit={pickCustomRemind}
              onCancel={() => setCustomCal(false)}
            />
          ) : (
            <>
              {matchedDates.length > 0 && (
                <>
                  <div className="vt-pop-head">Remind (Workspace &amp; email)</div>
                  {matchedDates.map((d, i) => (
                    <button
                      key={d.id}
                      type="button"
                      className={cx('vt-pop-item', i === activeIdx && 'selected')}
                      onMouseDown={(e) => { e.preventDefault(); pickItem(d); }}
                    >
                      <Icon n="bell" className="vt-at-ic" />
                      <span className="trunc">{d.title}</span>
                      <small className="trunc">{d.sub}</small>
                    </button>
                  ))}
                </>
              )}
              {matchedDates.length > 0 && matchedPeople.length > 0 && <div className="vt-pop-div" />}
              {matchedPeople.length > 0 && (
                <>
                  <div className="vt-pop-head">People</div>
                  {matchedPeople.map((p, pi) => {
                    const idx = matchedDates.length + pi;
                    return (
                      <button
                        key={p.e}
                        type="button"
                        className={cx('vt-pop-item', idx === activeIdx && 'selected')}
                        onMouseDown={(e) => { e.preventDefault(); pickItem({ kind: 'person', p }); }}
                      >
                        <Av p={p} size={20} status={false} />
                        <span className="trunc">{p.name}{p.e === s.me ? ' (you)' : ''}</span>
                        {p.job && <small className="trunc">{p.job}</small>}
                      </button>
                    );
                  })}
                </>
              )}
              {!menuItems.length && <p className="vt-pop-empty">No person or date matches “@{atQuery}”</p>}
            </>
          )}
        </div>
      )}

      {rems.length > 0 && (
        <div className="vt-rem-pills">
          {rems.map((r) => (
            <span key={r.id} className="vt-rem-pill">
              <Icon n="bell" />
              <span>{remindWhoLabel(r.recipients, s)} · {r.label}</span>
              <button type="button" aria-label="Remove reminder" onClick={() => setRems((l) => l.filter((x) => x.id !== r.id))}><Icon n="x" /></button>
            </span>
          ))}
        </div>
      )}

      <form className="vt-com-form" onSubmit={submit}>
        <input
          ref={inpRef}
          className="vt-com-inp"
          data-has-at="1"
          value={text}
          maxLength={2000}
          placeholder="Comment, @mention someone, or @remind…"
          aria-label="Write a task comment"
          onChange={(e) => { setText(e.target.value); syncAt(e.target.value, e.target.selectionStart); }}
          onKeyDown={onKeyDown}
        />
        <button type="button" className={cx('vt-at-btn', (atStart >= 0 || text.includes('@')) && 'is-on')} aria-label="Mention person or add reminder" title="Mention person or add reminder (@)" onClick={triggerAtBtn}>
          <Icon n="at" />
        </button>
        <button className="btn dark" disabled={!text.trim() || busy}>Send</button>
      </form>
    </div>
  );
}

// ── Notion / Linear Side-Peek Overlay Sheet (never squeezes the table!) ──
export function TaskPeek({ id, onOpen, onClose }) {
  const s = useStore(), nav = useContext(Nav);
  const t = (s.tasks || []).find((x) => x.id === id);
  const det = s.taskDetails[id];
  const [full, setFull] = useState(false);
  const [title, setTitle] = useState(t?.title || '');
  const [desc, setDesc] = useState(t?.desc || '');
  const [subTitle, setSubTitle] = useState('');
  const [showLog, setShowLog] = useState(false);
  const [busySub, setBusySub] = useState(false);
  const [hlCommentsOpen, setHlCommentsOpen] = useState(false);
  const titleBox = useRef(null);
  // a long title wraps and the box grows with it, also when the panel changes width
  useLayoutEffect(() => {
    const el = titleBox.current;
    if (!el) return undefined;
    const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
    fit();
    const ro = new ResizeObserver(() => requestAnimationFrame(fit));
    ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [title, full, !t]);

  useEffect(() => { s.loadTaskDetail(id); s.loadInlineComments('task', id); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (t) { setTitle(t.title); setDesc(t.desc || ''); } }, [t?.id, t?.title, t?.desc]);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open],.vt-at-pop')) { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  if (!t) return null;
  const parent = t.p ? (s.tasks || []).find((x) => x.id === t.p) : null;
  const subs = (s.tasks || []).filter((x) => x.p === t.id);
  const done = t.status === 'done', today = iso(), late = isOverdue(t, today);
  const dueLog = det?.due_log || [];
  const reminders = det?.reminders || [];
  const comments = det?.comments || [];

  const saveTitle = () => { if (title.trim() && title.trim() !== t.title) s.saveTask(t.id, { title: title.trim() }); else setTitle(t.title); };
  const saveDesc = () => { if (desc !== (t.desc || '')) s.saveTask(t.id, { desc }); };
  const addSubtask = async (e) => {
    e.preventDefault();
    const v = subTitle.trim();
    if (!v || busySub) return;
    setBusySub(true);
    const out = await s.saveTask(null, { title: v, p: t.id, g: t.g || null, who: t.who?.length ? t.who : [s.me], priority: t.priority });
    setBusySub(false);
    if (out) setSubTitle('');
  };

  const openHlCount = groupThreads(s.getInlineComments('task', id)).filter((th) => !th.resolved).length;

  return (
    <div className="vt-peek-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className={cx('vt-peek', full && 'is-full')} role="dialog" aria-label={t.title} data-cm-type="task" data-cm-target={t.id} data-cm-label={t.title}>
        <header className="vt-peek-h">
          <div className="vt-peek-crumb">
            <button type="button" className="vt-ic-btn" aria-label={full ? 'Side peek' : 'Expand view'} title={full ? 'Side peek' : 'Expand view'} onClick={() => setFull(!full)}>
              <Icon n={full ? 'arrows-in' : 'arrows-out'} />
            </button>
            {parent ? (
              <button type="button" className="vt-crumb-link" onClick={() => onOpen(parent.id)}>
                <span className="trunc">{parent.title}</span>
                <span>/</span>
                <b>Subtask</b>
              </button>
            ) : (
              <span className="vt-crumb-root">{t.g && s.groups[t.g] ? s.groups[t.g].name : 'Personal task'}</span>
            )}
          </div>
          <div className="vt-peek-acts">
            {t.due && (
              <button
                type="button"
                className="vt-ctl"
                title="Add task to Google Calendar"
                onClick={async () => {
                  const startsAt = `${t.due}T${t.due_time && /^\d{2}:\d{2}$/.test(t.due_time) ? t.due_time : '09:00'}:00+01:00`;
                  const details = `${t.desc ? `${t.desc}\n\n` : ''}Open task: ${window.location.origin}/team?view=workspace&v=office&t=${t.id}`;
                  const res = await s.syncToGoogleCalendar({ title: `Task: ${t.title}`, startsAt, durationMins: 30, details, taskId: t.id, eventId: t.cal_id || undefined });
                  if (res?.synced) s.say('Synced to Google Calendar');
                  else window.open(res?.fallbackUrl || buildGcalUrl({ title: `Task: ${t.title}`, startsAt, durationMins: 30, details }), '_blank', 'noopener,noreferrer');
                }}
              >
                <Icon n="calendar" /><span>Calendar</span>
              </button>
            )}
            {openHlCount > 0 && (
              <button type="button" className="vt-ctl" onClick={() => setHlCommentsOpen(true)}>
                <Icon n="chat-teardrop-text" /><span>Highlights · {openHlCount}</span>
              </button>
            )}
            <button type="button" className={cx('btn', done ? '' : 'orange')} onClick={() => s.saveTask(t.id, { status: done ? 'in_progress' : 'done' })}>
              <Icon n="check" /><span>{done ? 'Reopen' : 'Mark done'}</span>
            </button>
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
        </header>

        <div className="vt-peek-body">
          <textarea
            ref={titleBox}
            rows={1}
            className="vt-peek-title"
            value={title}
            maxLength={200}
            aria-label="Task title"
            onChange={(e) => setTitle(e.target.value.replace(/\s*\n\s*/g, ' '))}
            onBlur={saveTitle}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
          />

          {/* Accountability chips */}
          <div className="vt-acc">
            {done && t.on_time === true && <span className="vt-abadge ok">Completed on time</span>}
            {done && t.on_time === false && <span className="vt-abadge late num">{t.days_late}d late</span>}
            {!done && late && <span className="vt-abadge late num">Overdue by {t.days_late}d</span>}
            {done && t.days_to_done != null && <span className="vt-abadge num">{t.days_to_done === 0 ? 'Completed same day' : `Completed in ${t.days_to_done}d`}</span>}
            {t.ext > 0 && (
              <button type="button" className="vt-abadge warn num" onClick={() => setShowLog(!showLog)}>
                {t.ext} {t.ext === 1 ? 'extension' : 'extensions'} {showLog ? '▴' : '▾'}
              </button>
            )}
            {t.src && t.g && (
              <button type="button" className="vt-abadge src" onClick={() => { onClose(); nav.message({ g: t.g, id: t.src }); }}>
                Source message ↗
              </button>
            )}
          </div>

          {/* Notion-style borderless 2-column property list */}
          <dl className="vt-proplist">
            <dt>Status</dt>
            <dd><StatusPopover value={t.status} onChange={(st) => s.saveTask(t.id, { status: st })} /></dd>

            <dt>Priority</dt>
            <dd><PriorityPopover value={t.priority} onChange={(pr) => s.saveTask(t.id, { priority: pr })} /></dd>

            <dt>Due date</dt>
            <dd>
              <DueDatePopover
                value={t.due}
                dueTime={t.due_time}
                remind={t.remind}
                overdue={late}
                daysLate={t.days_late}
                extWhy={t.ext_why}
                align="start"
                emptyLabel="Add due date & reminder"
                onChange={(patch) => s.saveTask(t.id, patch)}
              />
            </dd>

            <dt>Responsible</dt>
            <dd><PeoplePopover value={t.who || []} align="start" emptyText="Add assignee" onChange={(who) => s.saveTask(t.id, { who })} /></dd>

            <dt>Informed</dt>
            <dd><PeoplePopover value={t.inf || []} align="start" emptyText="Add watcher" onChange={(inf) => s.saveTask(t.id, { inf })} /></dd>

            <dt>Project</dt>
            <dd><ProjectPopover value={t.g} onChange={(g) => s.saveTask(t.id, { g })} /></dd>

            <dt>Desk tags</dt>
            <dd>
              <DeskTagsControl value={t.tags || []} onChange={(tags) => s.saveTask(t.id, { tags })} />
            </dd>
          </dl>

          {showLog && dueLog.length > 0 && (
            <div className="vt-log">
              <h4>Due date extension history</h4>
              {dueLog.map((l) => (
                <div className="vt-log-row" key={l.id}>
                  <span className="num">{shortDate(l.old)} → <strong>{shortDate(l.new)}</strong></span>
                  {l.reason && <span className="vt-dtag">{l.reason}</span>}
                  <small>{s.first(l.by)} · {dayName(l.at)}</small>
                </div>
              ))}
            </div>
          )}

          {reminders.length > 0 && (
            <div className="vt-rem-list">
              <h4><Icon n="bell" />Scheduled reminders (Workspace &amp; email)</h4>
              {reminders.map((r) => (
                <div className="vt-rem-row" key={r.id}>
                  <span className="num"><strong>{formatRemindWhen(r.at)}</strong></span>
                  <span className="vt-rem-lbl">{r.label || (r.kind === 'due' ? 'Due date reminder' : 'Comment reminder')}</span>
                  <small>{r.to === s.me ? 'For you' : `For ${s.first(r.to)}`}</small>
                  <button type="button" className="vt-com-del" aria-label="Cancel reminder" title="Cancel reminder" onClick={() => s.deleteReminder(t.id, r.id)}>
                    <Icon n="x" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Borderless Notes / Description */}
          <section className="vt-psec">
            <h4>Notes</h4>
            <textarea
              className="vt-notes"
              rows={2}
              placeholder="Write a brief, paste links, or add context…"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              onBlur={saveDesc}
            />
          </section>

          {/* Subtasks */}
          <section className="vt-psec">
            <h4>Subtasks {subs.length > 0 && <span className="num">{subs.filter((x) => x.status === 'done').length}/{subs.length}</span>}</h4>
            <div className="vt-sublist">
              {subs.map((st) => {
                const sdone = st.status === 'done';
                return (
                  <div className={cx('vt-subrow', sdone && 'is-done')} key={st.id}>
                    <button type="button" className={cx('vt-ck', sdone && 'on')} aria-label={sdone ? `Reopen ${st.title}` : `Complete ${st.title}`}
                      onClick={() => s.saveTask(st.id, { status: sdone ? 'in_progress' : 'done' })}>
                      {sdone && <Icon n="check" />}
                    </button>
                    <button type="button" className="vt-sublink" onClick={() => onOpen(st.id)}>
                      <span className="trunc">{st.title}</span>
                      {st.sub_total > 0 && <span className="vt-chip num">{st.sub_done}/{st.sub_total}</span>}
                      {st.due && <small className="num">{shortDate(st.due)}</small>}
                      <Icon n="caret-right" />
                    </button>
                  </div>
                );
              })}
              <form className="vt-qadd compact" onSubmit={addSubtask}>
                <Icon n="plus" />
                <input value={subTitle} maxLength={200} placeholder="Add a subtask and press Enter…" aria-label="Add a subtask" onChange={(e) => setSubTitle(e.target.value)} />
                {subTitle.trim() && <button className="btn dark" disabled={busySub}>Add</button>}
              </form>
            </div>
          </section>

          {/* Discussions */}
          <section className="vt-psec">
            <h4>Discussions {comments.length > 0 && <span className="num">{comments.length}</span>}</h4>
            <div className="vt-coms">
              {comments.map((c) => (
                <div className="vt-com" key={c.id}>
                  <Av p={s.person(c.u)} size={28} status={false} />
                  <div className="vt-com-b">
                    <div className="vt-com-h">
                      <strong>{s.person(c.u).name}</strong>
                      <Time at={c.at} day />
                      {c.u === s.me && <button type="button" className="vt-com-del" aria-label="Delete comment" onClick={() => s.deleteTaskComment(t.id, c.id)}><Icon n="trash" /></button>}
                    </div>
                    <div className="vt-com-x"><Rich x={c.x} /></div>
                  </div>
                </div>
              ))}
              <TaskCommentComposer taskId={t.id} />
            </div>
          </section>

          <footer className="vt-peek-foot">
            <span className="vt-foot-meta">Created by {s.first(t.by)} · Updated {dayName(t.upd || t.at)}</span>
            <HoldButton
              label="Delete task"
              holdingLabel="Keep holding to delete…"
              onConfirm={async () => { if (await s.deleteTask(t.id)) { s.say('Task deleted'); onClose(); } }}
            />
          </footer>
        </div>
      </aside>
      {hlCommentsOpen && (
        <InlineCommentsDrawer type="task" target={t.id} title={`Highlights · ${t.title}`} onClose={() => setHlCommentsOpen(false)} />
      )}
    </div>
  );
}

// ── Quick Create Task Modal (used by "+ New task", keyboard 'C', and Chat "Create task") ──
export function NewTaskDialog({ initial = {}, onClose, onCreated }) {
  const s = useStore();
  const [title, setTitle] = useState(initial.title || '');
  const [desc, setDesc] = useState(initial.desc || '');
  const [status, setStatus] = useState(initial.status || 'not_started');
  const [priority, setPriority] = useState(initial.priority || 'medium');
  const [group, setGroup] = useState(initial.g || null);
  const [due, setDue] = useState(initial.due || null);
  const [dueTime, setDueTime] = useState(initial.due_time || null);
  const [remind, setRemind] = useState(initial.remind || 'none');
  const [who, setWho] = useState(initial.who || [s.me]);
  const [inf, setInf] = useState(initial.inf || []);
  const [tags, setTags] = useState(initial.tags || []);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    const out = await s.saveTask(null, {
      title: title.trim(), desc, status, priority, g: group || null, due: due || null, due_time: dueTime || null, remind: remind || 'none',
      who, inf, tags, ...(initial.p && { p: initial.p }), ...(initial.src && { src: initial.src }),
    });
    setBusy(false);
    if (out) { s.say('Task created'); onCreated?.(out); onClose(); }
  };

  return (
    <div className="vt-modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="vt-modal" role="dialog" aria-modal="true" aria-labelledby="ntkT">
        <form onSubmit={submit}>
          <div className="phed-head">
            <div>
              <h2 id="ntkT">{initial.src ? 'Create task from message' : 'New task'}</h2>
              <p>Syncs immediately to All Tasks and every Responsible or Informed person’s Office.</p>
            </div>
            <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
          <div className="vt-modal-body">
            <input className="vt-modal-title" autoFocus maxLength={200} placeholder="Task title…" value={title} onChange={(e) => setTitle(e.target.value)} required />
            <textarea className="vt-notes" rows={3} maxLength={4000} placeholder="Add brief, notes, or links…" value={desc} onChange={(e) => setDesc(e.target.value)} />
            <div className="vt-modal-props">
              <StatusPopover value={status} onChange={setStatus} />
              <PriorityPopover value={priority} onChange={setPriority} />
              <DueDatePopover value={due} dueTime={dueTime} remind={remind} align="start" emptyLabel="Due & remind" onChange={(p) => { setDue(p.due ?? null); setDueTime(p.due_time ?? null); setRemind(p.remind || 'none'); }} />
              <PeoplePopover value={who} align="start" label="Responsible" emptyText="Responsible" onChange={setWho} />
              <PeoplePopover value={inf} align="start" label="Informed" emptyText="Informed" onChange={setInf} />
              <ProjectPopover value={group} onChange={setGroup} emptyText="Personal" />
            </div>
            <div className="vt-modal-tags">
              <span>Desk tags</span>
              <DeskTagsControl value={tags} onChange={setTags} />
            </div>
          </div>
          <footer>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button className="btn dark" disabled={!title.trim() || busy}>{busy ? 'Creating…' : 'Create task'}</button>
          </footer>
        </form>
      </div>
    </div>
  );
}

// ── Zapier / Airtable-Style Visual Automations Overlay Sheet ──
export function AutomationsSheet({ onClose }) {
  const s = useStore();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [cadence, setCadence] = useState('weekly');
  const [dow, setDow] = useState(1);
  const [hour, setHour] = useState(9);
  const [dueOffset, setDueOffset] = useState(0);
  const [group, setGroup] = useState(null);
  const [who, setWho] = useState([s.me]);
  const [priority, setPriority] = useState('medium');
  const [busy, setBusy] = useState(false);

  useEffect(() => { s.loadTaskRules(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const rules = s.taskRules || [];
  const create = async (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    const id = await s.saveTaskRule(null, { title: title.trim(), cadence, dow: +dow, hour: +hour, due_offset: +dueOffset, g: group, who, priority, active: true });
    setBusy(false);
    if (id) { setTitle(''); setAdding(false); s.say('Automation active'); }
  };
  const whenText = (r) => {
    const hr = `${r.hour > 12 ? r.hour - 12 : r.hour || 12}:00 ${r.hour >= 12 ? 'pm' : 'am'} WAT`;
    if (r.cadence === 'daily') return `Every day · ${hr}`;
    if (r.cadence === 'weekdays') return `Mon–Fri · ${hr}`;
    if (r.cadence === 'monthly') return `Day ${r.dom} monthly · ${hr}`;
    return `Every ${DAYS_OF_WEEK.find((d) => d[0] === r.dow)?.[1] || 'Monday'} · ${hr}`;
  };

  return (
    <div className="vt-peek-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="vt-peek" role="dialog" aria-label="Task automations">
        <header className="vt-peek-h">
          <div className="vt-peek-crumb">
            <span className="vt-crumb-root">Automations</span>
          </div>
          <div className="vt-peek-acts">
            {s.allTasks && !adding && <button type="button" className="btn orange" onClick={() => setAdding(true)}><Icon n="plus" /><span>New automation</span></button>}
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
        </header>

        <div className="vt-peek-body">
          <p className="vt-auto-intro">Schedule recurring tasks like weekly client reports or daily standups. Triggers run automatically on Lagos time.</p>

          {adding && s.allTasks && (
            <form className="vt-flow-new" onSubmit={create}>
              <div className="vt-step-card">
                <span className="vt-step-k">1 · When</span>
                <div className="vt-step-row">
                  <ViewControlPopover label="Cadence" value={cadence} clearable={false} onChange={setCadence} align="start"
                    options={[{ value: 'weekdays', label: 'Weekdays (Mon–Fri)' }, { value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }]} />
                  {cadence === 'weekly' && (
                    <ViewControlPopover label="Day" value={dow} clearable={false} onChange={setDow} align="start"
                      options={DAYS_OF_WEEK.map(([n, l]) => ({ value: n, label: l }))} />
                  )}
                  <ViewControlPopover label="Time" value={hour} clearable={false} onChange={setHour} align="start"
                    options={Array.from({ length: 24 }, (_, h) => ({ value: h, label: h === 0 ? '12:00 am' : h < 12 ? `${h}:00 am` : h === 12 ? '12:00 pm' : `${h - 12}:00 pm` }))} />
                </div>
              </div>
              <div className="vt-flow-arrow" aria-hidden="true">↓</div>
              <div className="vt-step-card">
                <span className="vt-step-k">2 · Then create task</span>
                <input className="vt-modal-title sm" autoFocus maxLength={200} placeholder="e.g. Check Out inDrive Report" value={title} onChange={(e) => setTitle(e.target.value)} required />
                <div className="vt-modal-props">
                  <PriorityPopover value={priority} onChange={setPriority} />
                  <PeoplePopover value={who} align="start" emptyText="Assign" onChange={setWho} />
                  <ProjectPopover value={group} onChange={setGroup} emptyText="Personal" />
                  <ViewControlPopover label="Due" value={dueOffset} clearable={false} onChange={setDueOffset} align="start"
                    options={[{ value: 0, label: 'Due same day' }, { value: 1, label: 'Due +1 day' }, { value: 2, label: 'Due +2 days' }, { value: 7, label: 'Due +7 days' }]} />
                </div>
              </div>
              <div className="vt-flow-acts">
                <button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button>
                <button className="btn dark" disabled={!title.trim() || busy}>{busy ? 'Saving…' : 'Turn on automation'}</button>
              </div>
            </form>
          )}

          <div className="vt-flows">
            {rules.map((r) => (
              <article key={r.id} className={cx('vt-flow', !r.active && 'paused')}>
                <div className="vt-flow-top">
                  <div className="vt-flow-when">
                    <span className="vt-step-k">When</span>
                    <strong>{whenText(r)}</strong>
                  </div>
                  {s.allTasks && (
                    <div className="vt-flow-ctl">
                      <button type="button" role="switch" aria-checked={r.active} className={cx('vt-sw', r.active && 'on')} onClick={() => s.saveTaskRule(r.id, { ...r, active: !r.active })}>
                        <i aria-hidden="true" />
                      </button>
                      <button type="button" className="vt-com-del" aria-label={`Delete ${r.title}`} onClick={() => s.deleteTaskRule(r.id)}><Icon n="trash" /></button>
                    </div>
                  )}
                </div>
                <div className="vt-flow-then">
                  <span className="vt-step-k">Then create task</span>
                  <div className="vt-flow-task">
                    <strong>{r.title}</strong>
                    <div className="vt-flow-meta">
                      {r.g && s.groups[r.g] && <span>{s.groups[r.g].name}</span>}
                      {r.who?.length > 0 && <Faces who={r.who.slice(0, 3).map((e) => s.person(e))} size={18} />}
                      {r.last && <small>Last run {dayName(r.last)}</small>}
                    </div>
                  </div>
                </div>
              </article>
            ))}
            {!rules.length && !adding && (
              <div className="vt-empty-inline">
                <p>No automations yet.{s.allTasks ? ' Create one to generate recurring reports or reminders automatically.' : ''}</p>
              </div>
            )}
          </div>
        </div>
      </aside>
      {hlCommentsOpen && (
        <InlineCommentsDrawer type="task" target={t.id} title={`Highlights · ${t.title}`} onClose={() => setHlCommentsOpen(false)} />
      )}
    </div>
  );
}

// ── Gliding Underlined View Tabs (powered by BrandArt.useSlideIndicator) ──
export function GlidingTabs({ items, value, onChange, label }) {
  const ref = useRef(null);
  const ind = useSlideIndicator(ref, value);
  return (
    <div ref={ref} className="vt-tabs" role="tablist" aria-label={label}>
      <span
        className={cx('vt-tab-line', ind.animate && 'anim')}
        aria-hidden="true"
        style={{ opacity: ind.visible ? 1 : 0, width: ind.width, transform: `translate3d(${ind.left}px,0,0)` }}
      />
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="tab"
          aria-selected={value === it.id}
          className={cx('vt-tab', value === it.id && 'on')}
          onClick={() => onChange(it.id)}
        >
          <span>{it.label}</span>
          {it.count > 0 && <em className="num">{it.count}</em>}
        </button>
      ))}
    </div>
  );
}

// ── ALL TASKS SCREEN ──
export function AllTasks({ openTaskId, onOpenTask, triggerNew, triggerAuto, onClearTriggers }) {
  const s = useStore();
  const [view, setView] = useState('all'); // all | board | overdue | triage | stale | done
  const [groupBy, setGroupBy] = useState('none');
  const [sortBy, setSortBy] = useState('due');
  const [density, setDensity] = useState('comfortable');
  const [fields, setFields] = useTaskFields();
  const [q, setQ] = useState('');
  const [person, setPerson] = useState('');
  const [proj, setProj] = useState('');
  const [pri, setPri] = useState('');
  const [creating, setCreating] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [focusIdx, setFocusIdx] = useState(-1);

  useEffect(() => { if (s.tasks === null) s.loadTasks(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (triggerNew) { setCreating(true); onClearTriggers?.(); } }, [triggerNew, onClearTriggers]);
  useEffect(() => { if (triggerAuto) { setAutoOpen(true); onClearTriggers?.(); } }, [triggerAuto, onClearTriggers]);

  const today = iso();
  const all = s.tasks || [];
  const roots = useMemo(() => all.filter((t) => !t.p), [all]);
  const projects = Object.values(s.groups).filter((g) => g.kind === 'project' && !g.closed);

  const counts = useMemo(() => ({
    all: roots.filter((t) => t.status !== 'done').length,
    overdue: roots.filter((t) => isOverdue(t, today)).length,
    triage: roots.filter(isTriage).length,
    stale: roots.filter(isStale).length,
    done: roots.filter((t) => t.status === 'done').length,
  }), [roots, today]);

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const base = roots.filter((t) => {
      if (person && !t.who?.includes(person) && !t.inf?.includes(person)) return false;
      if (proj === '__personal__' ? !!t.g : proj && t.g !== proj) return false;
      if (pri && t.priority !== pri) return false;
      if (ql && !`${t.title} ${t.desc || ''} ${(t.tags || []).join(' ')}`.toLowerCase().includes(ql)) return false;
      if (view === 'all') return t.status !== 'done';
      if (view === 'overdue') return isOverdue(t, today);
      if (view === 'triage') return isTriage(t);
      if (view === 'stale') return isStale(t);
      if (view === 'done') return t.status === 'done';
      return true;
    });
    return sortTasks(base, sortBy);
  }, [roots, view, q, person, proj, pri, sortBy, today]);

  // Linear-grade keyboard navigation: J/K move focus, Enter opens Peek, X toggles Done, C opens New Task
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target?.closest?.('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open],.vt-peek')) return;
      if (e.key === 'c' || e.key === 'C') { e.preventDefault(); setCreating(true); }
      else if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); setFocusIdx((i) => Math.min(filtered.length - 1, i + 1)); }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); setFocusIdx((i) => Math.max(0, i - 1)); }
      else if (e.key === 'Enter' && focusIdx >= 0 && filtered[focusIdx]) { e.preventDefault(); onOpenTask(filtered[focusIdx].id); }
      else if ((e.key === 'x' || e.key === 'X') && focusIdx >= 0 && filtered[focusIdx]) {
        e.preventDefault();
        const t = filtered[focusIdx];
        s.saveTask(t.id, { status: t.status === 'done' ? 'in_progress' : 'done' });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [filtered, focusIdx, onOpenTask, s]);

  const tabItems = [
    { id: 'all', label: 'Table', count: counts.all },
    { id: 'board', label: 'Board' },
    { id: 'overdue', label: 'Overdue', count: counts.overdue },
    { id: 'triage', label: 'Needs triage', count: counts.triage },
    { id: 'stale', label: 'Stale', count: counts.stale },
    { id: 'done', label: 'Done', count: counts.done },
  ];

  return (
    <div className="vt-screen">
      {/* Sleek Airtable/Notion View Bar */}
      <div className="vt-vbar">
        <GlidingTabs items={tabItems} value={view} onChange={(v) => { setView(v); setFocusIdx(-1); }} label="Task views" />
        <div className="vt-ctls">
          <label className="vt-search">
            <Icon n="magnifying-glass" />
            <input value={q} placeholder="Search…" aria-label="Search tasks" onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')}><Icon n="x" /></button>}
          </label>
          {view !== 'board' && (
            <ViewControlPopover label="Group" value={groupBy} defaultValue="none" onChange={setGroupBy}
              options={[{ value: 'none', label: 'No grouping' }, { value: 'status', label: 'Status' }, { value: 'project', label: 'Project' }, { value: 'assignee', label: 'Assignee' }, { value: 'priority', label: 'Priority' }]} />
          )}
          <ViewControlPopover label="Person" value={person} defaultValue="" onChange={setPerson}
            options={[{ value: '', label: 'Everyone' }, ...s.team.map((p) => ({ value: p.e, label: p.e === s.me ? `${p.name} (you)` : p.name }))]} />
          <ViewControlPopover label="Project" value={proj} defaultValue="" onChange={setProj}
            options={[{ value: '', label: 'All projects' }, { value: '__personal__', label: 'Personal tasks', dot: '#8C887F' }, ...projects.map((g) => ({ value: g.id, label: g.name, dot: '#F75115' }))]} />
          <ViewControlPopover label="Priority" value={pri} defaultValue="" onChange={setPri}
            options={[{ value: '', label: 'Any priority' }, ...PRIORITIES.map((p) => ({ value: p.id, label: p.label, dot: p.color }))]} />
          {view !== 'board' && (
            <ViewControlPopover label="Sort" value={sortBy} defaultValue="due" onChange={setSortBy}
              options={[{ value: 'due', label: 'Due date' }, { value: 'priority', label: 'Priority' }, { value: 'status', label: 'Status' }, { value: 'updated', label: 'Last updated' }, { value: 'title', label: 'Title' }]} />
          )}
          {view !== 'board' && <FieldsPopover value={fields} onChange={setFields} />}
          {view !== 'board' && (
            <button type="button" className="vt-ctl vt-dens" title={`Row height: ${density}`} onClick={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}>
              {density === 'compact' ? 'Compact' : 'Standard'}
            </button>
          )}
        </div>
      </div>

      {/* Pure White Edge-to-Edge Canvas */}
      <div className="vt-canvas">
        {s.tasks === null ? <p className="sysl" style={{ padding: 24 }}>Loading tasks…</p>
          : view === 'board' ? (
            <TaskBoard tasks={filtered} defaults={{ ...(proj && proj !== '__personal__' && { g: proj }), ...(pri && { priority: pri }), who: [person || s.me] }} openTaskId={openTaskId} onOpen={onOpenTask} />
          ) : (
            <TaskGrid
              tasks={filtered}
              allTasks={all}
              groupBy={groupBy}
              sortBy={sortBy}
              onSort={setSortBy}
              density={density}
              openTaskId={openTaskId}
              focusIdx={focusIdx}
              defaults={{ ...(proj && proj !== '__personal__' && { g: proj }), ...(pri && { priority: pri }), who: [person || s.me] }}
              onOpen={onOpenTask}
              fields={fields}
            />
          )}
        {s.tasks !== null && !filtered.length && view !== 'all' && view !== 'board' && (
          <EmptyTasks title={`No ${tabItems.find((x) => x.id === view)?.label.toLowerCase()} tasks`} text="Everything in this view is clear." />
        )}
      </div>

      {creating && <NewTaskDialog initial={{ ...(proj && proj !== '__personal__' && { g: proj }), who: [person || s.me] }} onClose={() => setCreating(false)} onCreated={(t) => onOpenTask(t.id)} />}
      {autoOpen && <AutomationsDrawer scope="tasks" targetId={null} title="All Tasks" onClose={() => setAutoOpen(false)} />}
    </div>
  );
}

// ── OFFICE SCREEN (Strictly Personal Desk — only tasks tagged to the signed-in user) ──
export function Office({ openTaskId, onOpenTask, triggerNew, triggerAuto, onClearTriggers }) {
  const s = useStore();
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [proj, setProj] = useState('');
  const [pri, setPri] = useState('');
  const [role, setRole] = useState('all'); // all | who | inf
  const [groupBy, setGroupBy] = useState('none');
  const [sortBy, setSortBy] = useState('due');
  const [density, setDensity] = useState('comfortable');
  const [fields, setFields] = useTaskFields();
  const [creating, setCreating] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);

  useEffect(() => { if (s.tasks === null) s.loadTasks(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (triggerNew) { setCreating(true); onClearTriggers?.(); } }, [triggerNew, onClearTriggers]);
  useEffect(() => { if (triggerAuto) { setAutoOpen(true); onClearTriggers?.(); } }, [triggerAuto, onClearTriggers]);

  const today = iso();
  const all = s.tasks || [];
  const projects = useMemo(
    () => Object.values(s.groups).filter((g) => g.kind === 'project' && !g.closed).sort((a, b) => a.name.localeCompare(b.name)),
    [s.groups],
  );

  // Every task & subtask anywhere in Workspace where YOU are tagged (Responsible or Informed).
  // Subtasks whose parent is also tagged to you stay nested under that parent; standalone tagged subtasks appear directly.
  const deskTasks = useMemo(() => {
    const tagged = all.filter((t) => t.who?.includes(s.me) || t.inf?.includes(s.me));
    const taggedIds = new Set(tagged.map((t) => t.id));
    return tagged.filter((t) => !t.p || !taggedIds.has(t.p));
  }, [all, s.me]);

  const counts = useMemo(() => ({
    all: deskTasks.filter((t) => t.status !== 'done').length,
    next7: deskTasks.filter((t) => isNext7(t, today)).length,
    overdue: deskTasks.filter((t) => isOverdue(t, today)).length,
    triage: deskTasks.filter(isTriage).length,
    stale: deskTasks.filter(isStale).length,
    done: deskTasks.filter((t) => t.status === 'done').length,
  }), [deskTasks, today]);

  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const base = deskTasks.filter((t) => {
      if (tab === 'all' && t.status === 'done') return false;
      if (tab === 'next7' && !isNext7(t, today)) return false;
      if (tab === 'overdue' && !isOverdue(t, today)) return false;
      if (tab === 'triage' && !isTriage(t)) return false;
      if (tab === 'stale' && !isStale(t)) return false;
      if (tab === 'done' && t.status !== 'done') return false;
      if (proj === '__personal__' && t.g) return false;
      if (proj && proj !== '__personal__' && t.g !== proj) return false;
      if (pri && t.priority !== pri) return false;
      if (role === 'who' && !t.who?.includes(s.me)) return false;
      if (role === 'inf' && !t.inf?.includes(s.me)) return false;
      if (ql && !`${t.title} ${t.desc || ''} ${(t.tags || []).join(' ')} ${t.g ? s.groups[t.g]?.name || '' : ''}`.toLowerCase().includes(ql)) return false;
      return true;
    });
    return sortTasks(base, sortBy);
  }, [deskTasks, tab, q, proj, pri, role, sortBy, today, s.groups, s.me]);

  const defaults = { ...(proj && proj !== '__personal__' && { g: proj }), ...(pri && { priority: pri }), who: [s.me] };
  const tabItems = [
    { id: 'all', label: 'Open', count: counts.all },
    { id: 'next7', label: 'Next 7 days', count: counts.next7 },
    { id: 'overdue', label: 'Overdue', count: counts.overdue },
    { id: 'triage', label: 'Needs triage', count: counts.triage },
    { id: 'stale', label: 'Stale', count: counts.stale },
    { id: 'done', label: 'Done', count: counts.done },
  ];

  return (
    <div className="vt-screen">
      {/* Sleek Personal Studio Dark Strip — your own desk + live clickable counts */}
      <div className="vt-desk-bar">
        <div className="vt-desks">
          <span className="vt-desk on">
            <Av p={s.mine} size={20} status={false} /><span>My Desk</span>
          </span>
        </div>
        <div className="vt-desk-metrics num">
          <button type="button" onClick={() => setTab('all')}><strong>{counts.all}</strong> open</button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => setTab('next7')}><strong>{counts.next7}</strong> next 7d</button>
          <span aria-hidden="true">·</span>
          <button type="button" className={cx(counts.overdue > 0 && 'late')} onClick={() => setTab('overdue')}><strong>{counts.overdue}</strong> overdue</button>
        </div>
      </div>

      {/* Crisp View Bar */}
      <div className="vt-vbar">
        <GlidingTabs items={tabItems} value={tab} onChange={setTab} label="My Desk views" />
        <div className="vt-ctls">
          <label className="vt-search">
            <Icon n="magnifying-glass" />
            <input value={q} placeholder="Search…" aria-label="Search my desk" onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')}><Icon n="x" /></button>}
          </label>
          <ViewControlPopover label="Group" value={groupBy} defaultValue="none" onChange={setGroupBy}
            options={[{ value: 'none', label: 'No grouping' }, { value: 'status', label: 'Status' }, { value: 'project', label: 'Project' }, { value: 'priority', label: 'Priority' }]} />
          <ViewControlPopover label="Role" value={role} defaultValue="all" onChange={setRole}
            options={[{ value: 'all', label: 'All my tasks' }, { value: 'who', label: 'In charge (Responsible)', dot: '#F75115' }, { value: 'inf', label: 'Informed', dot: '#025BE0' }]} />
          <ViewControlPopover label="Project" value={proj} defaultValue="" onChange={setProj}
            options={[{ value: '', label: 'All projects' }, { value: '__personal__', label: 'Personal tasks', dot: '#8C887F' }, ...projects.map((g) => ({ value: g.id, label: g.name, dot: '#F75115' }))]} />
          <ViewControlPopover label="Priority" value={pri} defaultValue="" onChange={setPri}
            options={[{ value: '', label: 'Any priority' }, ...PRIORITIES.map((p) => ({ value: p.id, label: p.label, dot: p.color }))]} />
          <ViewControlPopover label="Sort" value={sortBy} defaultValue="due" onChange={setSortBy}
            options={[{ value: 'due', label: 'Due date' }, { value: 'priority', label: 'Priority' }, { value: 'status', label: 'Status' }, { value: 'updated', label: 'Last updated' }, { value: 'title', label: 'Title' }]} />
          <FieldsPopover value={fields} onChange={setFields} />
          <button type="button" className="vt-ctl vt-dens" onClick={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}>
            {density === 'compact' ? 'Compact' : 'Standard'}
          </button>
        </div>
      </div>

      {/* Pure White Edge-to-Edge Personal Desk Sheet */}
      <div className="vt-canvas">
        {s.tasks === null ? <p className="sysl" style={{ padding: 24 }}>Loading your desk…</p> : (
          <TaskGrid
            tasks={shown}
            allTasks={all}
            groupBy={groupBy}
            sortBy={sortBy}
            onSort={setSortBy}
            density={density}
            openTaskId={openTaskId}
            focusIdx={-1}
            defaults={defaults}
            onOpen={onOpenTask}
            fields={fields}
            deskMode
          />
        )}
        {s.tasks !== null && !shown.length && tab !== 'all' && (
          <EmptyTasks title={`No ${tabItems.find((x) => x.id === tab)?.label.toLowerCase()} items`} text="Your desk is clear here." />
        )}
      </div>

      {creating && <NewTaskDialog initial={defaults} onClose={() => setCreating(false)} onCreated={(t) => onOpenTask(t.id)} />}
      {autoOpen && <AutomationsDrawer scope="tasks" targetId={null} title="All Tasks · Office" onClose={() => setAutoOpen(false)} />}
    </div>
  );
}

export function EmptyTasks({ title = 'No tasks yet', text = 'Create a task or turn any chat message into one.' }) {
  return (
    <div className="vt-empty">
      <div className="ws-empty-stage" aria-hidden="true">
        <Steps />
        <WsIllo name="clipboard" accent="#F75115" size={76} />
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
