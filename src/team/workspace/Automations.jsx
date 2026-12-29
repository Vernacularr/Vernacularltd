// Expressive Vernacular Automation Studio (Monday.com Recipe Sentences + Airtable Multi-Step Logic,
// Dynamic {{Tokens}}, 1-Click Studio Templates, Test Run & Live Run History).
// Unified across All Tasks / Office (scope='tasks') AND every Custom Database (scope='database').
import { useEffect, useMemo, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Icon, cx, dayName, useStore } from './kit.jsx';
import { PRIORITIES, PeoplePopover, STATUSES } from './TaskCells.jsx';

const TASK_TRIGGERS = [
  { id: 'status_changed', label: 'Status changes', desc: 'When a task moves to a status' },
  { id: 'item_created', label: 'Task is created', desc: 'When any new task is added' },
  { id: 'field_changed', label: 'Field changes', desc: 'When due date, priority, or assignee changes' },
  { id: 'all_subtasks_done', label: 'All subtasks completed', desc: 'When every subtask under a task is Done' },
  { id: 'comment_added', label: 'Comment is posted', desc: 'When someone comments on a task' },
  { id: 'due_arrives', label: 'Due date arrives / overdue', desc: 'Daily check for tasks due or past due' },
  { id: 'schedule', label: 'On a schedule (WAT)', desc: 'Run daily, weekdays, Mon–Sat, weekly, or monthly' },
];

const DB_TRIGGERS = [
  { id: 'status_changed', label: 'Status changes', desc: 'When a row status changes' },
  { id: 'item_created', label: 'Row is created', desc: 'When a new entry is added to this database' },
  { id: 'field_changed', label: 'Property changes', desc: 'When any column value changes' },
  { id: 'due_arrives', label: 'Date arrives', desc: 'Daily check when a date column matches today' },
  { id: 'schedule', label: 'On a schedule (WAT)', desc: 'Run daily, weekdays, Mon–Sat, weekly, or monthly' },
];

const DB_STATUS_OPTS = [
  { id: '', label: 'Any status' },
  { id: 'not_started', label: 'Not started' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'in_review', label: 'In review' },
  { id: 'done', label: 'Done' },
];

const TASK_STATUS_OPTS = [
  { id: '', label: 'Any status' },
  ...STATUSES.map((x) => ({ id: x.id, label: x.label })),
];

const COND_OPS = [
  { id: 'is', label: 'is' },
  { id: 'is_not', label: 'is not' },
  { id: 'contains', label: 'contains' },
  { id: 'empty', label: 'is empty' },
  { id: 'not_empty', label: 'is not empty' },
  { id: 'gt', label: 'greater than' },
  { id: 'lt', label: 'less than' },
];

const ACTION_TYPES = [
  { id: 'notify', label: 'Notify people (Activity + Push)', k: '🔔' },
  { id: 'post_chat', label: 'Post message in Chat', k: '💬' },
  { id: 'send_email', label: 'Send Email (Resend)', k: '✉' },
  { id: 'update_field', label: 'Update field / property', k: '✎' },
  { id: 'create_task', label: 'Create a Task in All Tasks', k: '✓' },
  { id: 'create_subtask', label: 'Create a Subtask', k: '↳', tasksOnly: true },
  { id: 'create_db_row', label: 'Create Row in a Database', k: '▦' },
  { id: 'add_comment', label: 'Add Comment on item', k: '“' },
];

const RECIPIENT_MODES = [
  { id: 'informed', label: 'Informed people' },
  { id: 'responsible', label: 'Responsible / Owner' },
  { id: 'everyone', label: 'Everyone in Workspace' },
  { id: 'project', label: 'Project members' },
  { id: 'admins', label: 'Admins' },
  { id: 'people', label: 'Specific teammates' },
];

const CADENCES = [
  { id: 'weekdays', label: 'Weekdays (Mon–Fri)' },
  { id: 'mon_sat', label: 'Mon–Sat' },
  { id: 'daily', label: 'Every day' },
  { id: 'weekly', label: 'Specific days of week' },
  { id: 'monthly', label: 'Monthly (day of month)' },
];

const WEEKDAYS = [[1, 'Mo'], [2, 'Tu'], [3, 'We'], [4, 'Th'], [5, 'Fr'], [6, 'Sa'], [7, 'Su']];
const HOURS = Array.from({ length: 17 }, (_, i) => i + 6).map((h) => ({
  id: String(h),
  label: `${h > 12 ? h - 12 : h}:00 ${h >= 12 ? 'pm' : 'am'} WAT`,
}));

// ── 1-Click Vernacular Studio Recipe Gallery (inspired by Vernacular's real Notion rituals + Monday/Airtable) ──
const TASK_RECIPES = [
  {
    name: 'Review Alert → Notify Informed',
    tag: 'Status',
    trigger: { type: 'status_changed', to: 'in_review' },
    conditions: { match: 'all', rules: [] },
    actions: [{ type: 'notify', to: 'informed', message: '{{title}} is waiting on your review — {{actor}}' }],
  },
  {
    name: 'Completed Task → Stamp & Notify Informed',
    tag: 'Status',
    trigger: { type: 'status_changed', to: 'done' },
    conditions: { match: 'all', rules: [] },
    actions: [
      { type: 'update_field', field: 'completed', mode: 'today' },
      { type: 'notify', to: 'informed', message: 'Done with {{title}} — {{actor}}' },
    ],
  },
  {
    name: 'All Subtasks Done → Complete Parent',
    tag: 'Subtasks',
    trigger: { type: 'all_subtasks_done' },
    conditions: { match: 'all', rules: [{ field: 'status', op: 'is_not', val: 'done' }] },
    actions: [
      { type: 'update_field', field: 'status', mode: 'set', value: 'done' },
      { type: 'add_comment', message: 'All subtasks finished — automatically marked Done.' },
    ],
  },
  {
    name: 'Deadline Shift Watchdog',
    tag: 'Deadlines',
    trigger: { type: 'field_changed', field: 'due' },
    conditions: { match: 'all', rules: [{ field: 'status', op: 'is_not', val: 'done' }] },
    actions: [
      { type: 'post_chat', channel: 'project', message: 'Due date shifted on "{{title}}" to {{due}} (by {{actor}}).' },
      { type: 'notify', to: 'informed', message: 'Due date changed on {{title}} → {{due}}' },
    ],
  },
  {
    name: 'Village People — 9am Morning Ritual',
    tag: 'Ritual',
    trigger: { type: 'schedule', cadence: 'mon_sat', hour_lagos: 9 },
    conditions: { match: 'all', rules: [] },
    actions: [
      { type: 'post_chat', channel: 'general', message: 'Rise and shine Villagers! Check your emails for meetings and your Office desk for pending or due tasks today ({{today}}). Keep boards updated and follow up on all threads. Have a great day!' },
      { type: 'notify', to: 'everyone', message: 'Rise and shine Villager — check your Office desk & emails for today.' },
    ],
  },
  {
    name: 'Smart Overdue Nudge (12pm)',
    tag: 'Deadlines',
    trigger: { type: 'due_arrives', overdue: true, hour_lagos: 12 },
    conditions: { match: 'all', rules: [{ field: 'status', op: 'is_not', val: 'done' }] },
    actions: [
      { type: 'notify', to: 'responsible', message: 'Overdue: "{{title}}" (due {{due}}) — please complete it or update the deadline.' },
    ],
  },
  {
    name: 'Hush — 2pm Afternoon Check-in',
    tag: 'Ritual',
    trigger: { type: 'schedule', cadence: 'weekdays', hour_lagos: 14 },
    conditions: { match: 'all', rules: [] },
    actions: [
      { type: 'notify', to: 'everyone', message: 'Hey! Take a minute to check Activity & your Office desk — update task progress and next steps for teammates.' },
    ],
  },
  {
    name: 'Hush — 5pm Clock-Out Reminder',
    tag: 'Ritual',
    trigger: { type: 'schedule', cadence: 'weekdays', hour_lagos: 17 },
    conditions: { match: 'all', rules: [] },
    actions: [
      { type: 'notify', to: 'everyone', message: 'Trust you did great today. Before clocking out, ensure your deadlines and teammates are updated on your tasks.' },
    ],
  },
  {
    name: 'Weekly Client Report Task (Mon 4pm)',
    tag: 'Recurring',
    trigger: { type: 'schedule', cadence: 'weekly', days: [1], hour_lagos: 16 },
    conditions: { match: 'all', rules: [] },
    actions: [
      { type: 'create_task', title: 'Weekly Client Report Sheet Reminder', desc: 'Review and update weekly report sheet.', priority: 'high', status: 'not_started', due_offset: 0, who_mode: 'admins', who: [] },
    ],
  },
];

const DB_RECIPES = [
  {
    name: 'Row Approved → Create Real Task in All Tasks',
    tag: 'Bridge',
    trigger: { type: 'status_changed', to: 'in_progress' },
    conditions: { match: 'all', rules: [] },
    actions: [
      { type: 'create_task', title: '{{title}}', desc: 'Triggered automatically from database.', priority: 'medium', status: 'in_progress', due_offset: 2, who_mode: 'responsible', who: [] },
      { type: 'notify', to: 'responsible', message: 'Created task for "{{title}}" — now in progress.' },
    ],
  },
  {
    name: 'Ready for Review → Notify Owner & Chat',
    tag: 'Status',
    trigger: { type: 'status_changed', to: 'in_review' },
    conditions: { match: 'all', rules: [] },
    actions: [
      { type: 'notify', to: 'responsible', message: '"{{title}}" is ready for review ({{actor}}).' },
      { type: 'post_chat', channel: 'general', message: 'Ready for review: {{title}} (updated by {{actor}}).' },
    ],
  },
  {
    name: 'New Row Added → Notify & Comment',
    tag: 'Intake',
    trigger: { type: 'item_created' },
    conditions: { match: 'all', rules: [] },
    actions: [
      { type: 'add_comment', message: 'Logged by {{actor}} on {{today}}.' },
      { type: 'notify', to: 'admins', message: 'New entry added: {{title}}' },
    ],
  },
  {
    name: 'Date Arrives → Remind Owner (9am WAT)',
    tag: 'Dates',
    trigger: { type: 'due_arrives', field: 'date', offset_days: 0, hour_lagos: 9 },
    conditions: { match: 'all', rules: [{ field: 'status', op: 'is_not', val: 'done' }] },
    actions: [
      { type: 'notify', to: 'responsible', message: 'Due today: {{title}}' },
    ],
  },
];

// Compact zero-native-<select> picker pill
function AutoPick({ value, options, placeholder = 'Choose…', onChange, className }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => String(o.id) === String(value));
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('va-pick', className)}>
        <span className="trunc">{cur ? cur.label : placeholder}</span>
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-scroll" style={{ maxHeight: 240 }}>
              {options.map((o) => (
                <button
                  key={String(o.id)}
                  type="button"
                  className={cx('vt-pop-item', String(value) === String(o.id) && 'selected')}
                  onClick={() => { onChange(o.id); setOpen(false); }}
                >
                  <span className="trunc">{o.label}</span>
                  {String(value) === String(o.id) && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// Human-readable Monday.com sentence summary for any rule
function describeTrigger(tr = {}, scope, schema = []) {
  const t = tr.type || 'status_changed';
  const statusMap = Object.fromEntries((scope === 'tasks' ? TASK_STATUS_OPTS : DB_STATUS_OPTS).map((x) => [x.id, x.label]));
  if (t === 'item_created') return scope === 'tasks' ? 'a task is created' : 'a row is created';
  if (t === 'status_changed') return `Status changes${tr.to ? ` to ${statusMap[tr.to] || tr.to}` : ''}`;
  if (t === 'field_changed') {
    const fLabel = schema.find((c) => c.id === tr.field)?.name || { due: 'Due date', priority: 'Priority', who: 'Responsible', inf: 'Informed', status: 'Status' }[tr.field] || tr.field || 'a field';
    return `${fLabel} changes${tr.to ? ` to ${tr.to}` : ''}`;
  }
  if (t === 'all_subtasks_done') return 'all subtasks are completed';
  if (t === 'comment_added') return 'a comment is posted';
  if (t === 'due_arrives') return tr.overdue ? `a task is overdue (${tr.hour_lagos ?? 12}:00 WAT)` : `due date arrives (${tr.hour_lagos ?? 9}:00 WAT)`;
  if (t === 'schedule') {
    const cad = { weekdays: 'every weekday', mon_sat: 'Mon–Sat', daily: 'every day', weekly: 'weekly', monthly: `monthly (day ${tr.day_of_month || 1})` }[tr.cadence || 'weekdays'] || 'on schedule';
    const hr = tr.hour_lagos ?? 9;
    return `${cad} at ${hr > 12 ? hr - 12 : hr}:00 ${hr >= 12 ? 'pm' : 'am'} WAT`;
  }
  return 'triggered';
}

function describeAction(a = {}) {
  if (a.type === 'notify') return `notify ${RECIPIENT_MODES.find((x) => x.id === a.to)?.label?.toLowerCase() || 'team'}`;
  if (a.type === 'post_chat') return `post in ${a.channel === 'project' ? 'Project chat' : a.channel === 'group' ? 'selected channel' : 'General chat'}`;
  if (a.type === 'send_email') return `email ${RECIPIENT_MODES.find((x) => x.id === a.to)?.label?.toLowerCase() || 'team'}`;
  if (a.type === 'update_field') return `set ${a.field || 'field'}${a.mode === 'clear' ? ' (clear)' : a.mode === 'today' ? ' to today' : a.mode === 'shift_days' ? ` (+${a.days || 0}d)` : a.value ? ` = ${a.value}` : ''}`;
  if (a.type === 'create_task') return `create task "${a.title || '{{title}}'}"`;
  if (a.type === 'create_subtask') return `add subtask "${a.title || 'step'}"`;
  if (a.type === 'create_db_row') return `add row "${a.title || '{{title}}'}" to database`;
  if (a.type === 'add_comment') return 'add audit comment';
  return a.type || 'action';
}

// Compact progressive-disclosure Variable Popover (replaces cluttered 9-pill token bar)
function TokenBar({ tokens, onInsert }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="va-tokens">
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className="va-var-btn">
          <Icon n="plus" />
          <span>Insert variable</span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={4} align="start" className="vt-pop-pos">
            <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
              <div className="vt-pop-head">Dynamic variables</div>
              <div className="vt-pop-scroll" style={{ maxHeight: 240 }}>
                {tokens.map((tk) => (
                  <button
                    key={tk.id}
                    type="button"
                    className="vt-pop-item"
                    onClick={() => { onInsert(tk.id); setOpen(false); }}
                  >
                    <span className="trunc">{tk.label}</span>
                    <small className="va-var-code">{tk.id}</small>
                  </button>
                ))}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

// ── Main Unified Automations Drawer (used in All Tasks AND every Custom Database!) ──
export default function AutomationsDrawer({
  scope = 'tasks', // 'tasks' | 'database'
  targetId = null,
  title = 'All Tasks',
  schema = [],
  onClose,
}) {
  const s = useStore();
  const key = `${scope}:${targetId || 'all'}`;
  const rules = s.automations?.[key] || [];
  const runs = s.automationRuns?.[key] || [];

  const [tab, setTab] = useState('rules'); // 'rules' | 'recipes' | 'history'
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null); // null or draft object
  const [busy, setBusy] = useState(false);
  const [testOut, setTestOut] = useState(null); // { id, status, summary, details }

  useEffect(() => {
    s.loadAutomations(scope, targetId);
    s.loadAutomationRuns(scope, targetId);
    if (s.pages === null) s.loadPages();
  }, [scope, targetId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const triggers = scope === 'tasks' ? TASK_TRIGGERS : DB_TRIGGERS;
  const statusOpts = scope === 'tasks' ? TASK_STATUS_OPTS : DB_STATUS_OPTS;
  const recipes = scope === 'tasks' ? TASK_RECIPES : DB_RECIPES;

  const fields = useMemo(() => {
    if (scope === 'tasks') {
      return [
        { id: 'status', label: 'Status' },
        { id: 'priority', label: 'Priority' },
        { id: 'due', label: 'Due date' },
        { id: 'completed', label: 'Completed timestamp' },
        { id: 'who', label: 'Responsible' },
        { id: 'inf', label: 'Informed' },
        { id: 'title', label: 'Title' },
      ];
    }
    return [
      { id: 'title', label: 'Name' },
      ...schema.map((c) => ({ id: c.id, label: c.name })),
    ];
  }, [scope, schema]);

  const tokens = useMemo(() => {
    const base = [
      { id: '{{title}}', label: 'Title' },
      { id: '{{status}}', label: 'Status' },
      { id: '{{actor}}', label: 'Actor' },
      { id: '{{due}}', label: 'Date' },
      { id: '{{today}}', label: 'Today' },
    ];
    if (scope === 'tasks') {
      base.push({ id: '{{priority}}', label: 'Priority' }, { id: '{{project}}', label: 'Project' }, { id: '{{responsible}}', label: 'Responsible' }, { id: '{{informed}}', label: 'Informed' });
    } else {
      schema.slice(0, 6).forEach((c) => base.push({ id: `{{prop.${c.id}}}`, label: c.name }));
    }
    return base;
  }, [scope, schema]);

  const chatGroups = useMemo(
    () => Object.values(s.groups).filter((g) => !g.closed && g.kind !== 'dm').map((g) => ({ id: g.id, label: g.name })),
    [s.groups],
  );
  const projectOpts = useMemo(
    () => [{ id: '', label: 'Personal (no project)' }, { id: 'same', label: 'Same project as trigger' }, ...Object.values(s.groups).filter((g) => !g.closed && g.kind === 'project').map((g) => ({ id: g.id, label: g.name }))],
    [s.groups],
  );
  const dbOpts = useMemo(
    () => (s.pages || []).filter((p) => p.kind === 'database').map((p) => ({ id: p.id, label: p.title })),
    [s.pages],
  );

  const openBlank = () => {
    setTestOut(null);
    setEditing({
      id: null,
      name: '',
      enabled: true,
      trigger: { type: 'status_changed', to: 'in_review' },
      conditions: { match: 'all', rules: [] },
      actions: [{ type: 'notify', to: scope === 'tasks' ? 'informed' : 'responsible', message: '{{title}} moved to {{status}} by {{actor}}' }],
    });
  };

  const installRecipe = (rec) => {
    setTestOut(null);
    setEditing({
      id: null,
      name: rec.name,
      enabled: true,
      trigger: JSON.parse(JSON.stringify(rec.trigger)),
      conditions: JSON.parse(JSON.stringify(rec.conditions)),
      actions: JSON.parse(JSON.stringify(rec.actions)),
    });
    setTab('rules');
  };

  const saveEditing = async (e) => {
    e.preventDefault();
    if (!editing || !editing.name.trim() || busy) return;
    setBusy(true);
    const out = await s.saveAutomation(editing.id, {
      scope,
      target_id: targetId,
      name: editing.name.trim(),
      enabled: editing.enabled,
      trigger: editing.trigger,
      conditions: editing.conditions,
      actions: editing.actions,
    });
    setBusy(false);
    if (out) {
      setEditing(null);
      s.say(editing.id ? 'Automation updated' : 'Automation live');
    }
  };

  const runTest = async (ruleId, dry = true) => {
    setBusy(true);
    const res = await s.testAutomation(ruleId, null, dry);
    setBusy(false);
    if (res) {
      setTestOut({ id: ruleId, dry, ...res });
      if (!dry) {
        s.loadAutomationRuns(scope, targetId);
        s.loadAutomations(scope, targetId);
        s.say(res.status === 'ok' ? 'Test run executed' : `Test: ${res.status}`);
      }
    }
  };

  const shownRules = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return rules.filter((r) => !ql || r.name.toLowerCase().includes(ql) || describeTrigger(r.trigger, scope, schema).toLowerCase().includes(ql));
  }, [rules, q, scope, schema]);

  const patchEd = (fn) => setEditing((cur) => (cur ? fn(cur) : cur));

  return (
    <div className="vt-peek-bg" onClick={onClose}>
      <aside className="vt-peek is-auto-peek" role="dialog" aria-label={`${title} automations`} onClick={(e) => e.stopPropagation()}>
        <header className="vt-peek-h">
          <div className="vt-peek-crumb">
            <span className="va-bolt" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
            </span>
            <span className="vt-crumb-root trunc">Automations <em className="va-crumb-sub">· {title}</em></span>
          </div>
          <div className="vt-peek-acts">
            {!editing && (
              <button type="button" className="btn orange vt-sm-cta" onClick={openBlank}>
                <Icon n="plus" /><span>New automation</span>
              </button>
            )}
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}>
              <Icon n="x" />
            </button>
          </div>
        </header>

        {/* Tabs */}
        {!editing && (
          <div className="va-tabs" role="tablist" aria-label="Automation views">
            <button type="button" role="tab" aria-selected={tab === 'rules'} className={cx(tab === 'rules' && 'on')} onClick={() => setTab('rules')}>
              Rules <em className="num">{rules.length}</em>
            </button>
            <button type="button" role="tab" aria-selected={tab === 'recipes'} className={cx(tab === 'recipes' && 'on')} onClick={() => setTab('recipes')}>
              Studio recipes <em className="num">{recipes.length}</em>
            </button>
            <button type="button" role="tab" aria-selected={tab === 'history'} className={cx(tab === 'history' && 'on')} onClick={() => { setTab('history'); s.loadAutomationRuns(scope, targetId); }}>
              Run history <em className="num">{runs.length}</em>
            </button>
          </div>
        )}

        <div className="vt-peek-body va-body">
          {/* ── VISUAL RECIPE BUILDER (WHEN → ONLY IF → THEN) ── */}
          {editing ? (
            <form className="va-editor" onSubmit={saveEditing}>
              <div className="va-ed-top">
                <button type="button" className="vt-ctl" onClick={() => setEditing(null)}>
                  <Icon n="caret-left" /><span>All rules</span>
                </button>
                <input
                  className="va-name-inp"
                  autoFocus
                  maxLength={140}
                  placeholder="Name this automation (e.g. Review Alert)…"
                  value={editing.name}
                  onChange={(e) => patchEd((x) => ({ ...x, name: e.target.value }))}
                  required
                />
              </div>

              {/* Monday.com Live Plain-English Sentence Banner */}
              <div className="va-sentence">
                <span className="va-s-when">When</span> <strong>{describeTrigger(editing.trigger, scope, schema)}</strong>
                {(editing.conditions?.rules || []).length > 0 && (
                  <> <span className="va-s-if">only if</span> <strong>{editing.conditions.rules.length} {editing.conditions.rules.length === 1 ? 'condition' : 'conditions'} match</strong></>
                )}
                {' '}<span className="va-s-then">then</span>{' '}
                <strong>{(editing.actions || []).map((a) => describeAction(a)).join(' + ') || 'choose an action'}</strong>.
              </div>

              {/* Linear-style Vertical Timeline Flow (When → Only if → Then) */}
              <div className="va-rail">
              {/* STEP 1: WHEN (TRIGGER) */}
              <section className="va-stage va-stage-when">
                <span className="va-rail-dot accent" aria-hidden="true" />
                <header className="va-stage-h">
                  <span className="va-badge when">When</span>
                </header>
                <div className="va-row">
                  <AutoPick
                    value={editing.trigger.type}
                    options={triggers}
                    onChange={(type) => patchEd((x) => ({
                      ...x,
                      trigger: type === 'schedule'
                        ? { type, cadence: 'weekdays', days: [1], day_of_month: 1, hour_lagos: 9 }
                        : type === 'due_arrives'
                          ? { type, field: scope === 'tasks' ? 'due' : 'date', offset_days: 0, overdue: false, hour_lagos: 9 }
                          : type === 'field_changed'
                            ? { type, field: fields[0]?.id || 'status', to: '' }
                            : type === 'status_changed'
                              ? { type, to: 'in_review', from: '' }
                              : { type },
                    }))}
                  />

                  {editing.trigger.type === 'status_changed' && (
                    <>
                      <span className="va-mid">changes to</span>
                      <AutoPick
                        value={editing.trigger.to || ''}
                        options={statusOpts}
                        onChange={(to) => patchEd((x) => ({ ...x, trigger: { ...x.trigger, to } }))}
                      />
                    </>
                  )}

                  {editing.trigger.type === 'field_changed' && (
                    <>
                      <span className="va-mid">field</span>
                      <AutoPick
                        value={editing.trigger.field || ''}
                        options={fields}
                        onChange={(field) => patchEd((x) => ({ ...x, trigger: { ...x.trigger, field } }))}
                      />
                    </>
                  )}

                  {editing.trigger.type === 'due_arrives' && (
                    <>
                      <AutoPick
                        value={editing.trigger.overdue ? 'overdue' : 'today'}
                        options={[{ id: 'today', label: 'On due date' }, { id: 'overdue', label: 'When overdue' }]}
                        onChange={(v) => patchEd((x) => ({ ...x, trigger: { ...x.trigger, overdue: v === 'overdue' } }))}
                      />
                      <AutoPick
                        value={String(editing.trigger.hour_lagos ?? 9)}
                        options={HOURS}
                        onChange={(h) => patchEd((x) => ({ ...x, trigger: { ...x.trigger, hour_lagos: Number(h) } }))}
                      />
                    </>
                  )}

                  {editing.trigger.type === 'schedule' && (
                    <>
                      <AutoPick
                        value={editing.trigger.cadence || 'weekdays'}
                        options={CADENCES}
                        onChange={(cadence) => patchEd((x) => ({ ...x, trigger: { ...x.trigger, cadence } }))}
                      />
                      <AutoPick
                        value={String(editing.trigger.hour_lagos ?? 9)}
                        options={HOURS}
                        onChange={(h) => patchEd((x) => ({ ...x, trigger: { ...x.trigger, hour_lagos: Number(h) } }))}
                      />
                    </>
                  )}
                </div>

                {editing.trigger.type === 'schedule' && editing.trigger.cadence === 'weekly' && (
                  <div className="va-days">
                    {WEEKDAYS.map(([d, lab]) => {
                      const days = Array.isArray(editing.trigger.days) ? editing.trigger.days : [1];
                      const on = days.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          className={cx('va-day', on && 'on')}
                          onClick={() => patchEd((x) => {
                            const cur = Array.isArray(x.trigger.days) ? x.trigger.days : [1];
                            const next = cur.includes(d) ? cur.filter((v) => v !== d) : [...cur, d].sort();
                            return { ...x, trigger: { ...x.trigger, days: next.length ? next : [1] } };
                          })}
                        >
                          {lab}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* STEP 2: ONLY IF (CONDITIONS) */}
              <section className="va-stage va-stage-if">
                <span className="va-rail-dot" aria-hidden="true" />
                <header className="va-stage-h">
                  <span className="va-badge if">Only if</span>
                  <em>optional</em>
                  {(editing.conditions?.rules || []).length > 1 && (
                    <div className="va-match-tog">
                      <button type="button" className={cx((editing.conditions.match || 'all') === 'all' && 'on')} onClick={() => patchEd((x) => ({ ...x, conditions: { ...x.conditions, match: 'all' } }))}>Match all</button>
                      <button type="button" className={cx(editing.conditions.match === 'any' && 'on')} onClick={() => patchEd((x) => ({ ...x, conditions: { ...x.conditions, match: 'any' } }))}>Match any</button>
                    </div>
                  )}
                </header>

                {(editing.conditions?.rules || []).map((c, ci) => {
                  const needsVal = !['empty', 'not_empty'].includes(c.op);
                  return (
                    <div key={ci} className="va-cond-row">
                      <AutoPick
                        value={c.field}
                        options={fields}
                        onChange={(field) => patchEd((x) => ({ ...x, conditions: { ...x.conditions, rules: x.conditions.rules.map((r, i) => (i === ci ? { ...r, field } : r)) } }))}
                      />
                      <AutoPick
                        value={c.op}
                        options={COND_OPS}
                        onChange={(op) => patchEd((x) => ({ ...x, conditions: { ...x.conditions, rules: x.conditions.rules.map((r, i) => (i === ci ? { ...r, op } : r)) } }))}
                      />
                      {needsVal && (
                        c.field === 'status' ? (
                          <AutoPick
                            value={c.val || ''}
                            options={statusOpts.filter((o) => o.id)}
                            onChange={(val) => patchEd((x) => ({ ...x, conditions: { ...x.conditions, rules: x.conditions.rules.map((r, i) => (i === ci ? { ...r, val } : r)) } }))}
                          />
                        ) : c.field === 'priority' ? (
                          <AutoPick
                            value={c.val || 'high'}
                            options={PRIORITIES.map((p) => ({ id: p.id, label: p.label }))}
                            onChange={(val) => patchEd((x) => ({ ...x, conditions: { ...x.conditions, rules: x.conditions.rules.map((r, i) => (i === ci ? { ...r, val } : r)) } }))}
                          />
                        ) : (
                          <input
                            className="va-inp"
                            placeholder="Value…"
                            value={c.val || ''}
                            onChange={(e) => patchEd((x) => ({ ...x, conditions: { ...x.conditions, rules: x.conditions.rules.map((r, i) => (i === ci ? { ...r, val: e.target.value } : r)) } }))}
                          />
                        )
                      )}
                      <button
                        type="button"
                        className="vt-com-del"
                        aria-label="Remove condition"
                        onClick={() => patchEd((x) => ({ ...x, conditions: { ...x.conditions, rules: x.conditions.rules.filter((_, i) => i !== ci) } }))}
                      >
                        <Icon n="x" />
                      </button>
                    </div>
                  );
                })}

                <button
                  type="button"
                  className="va-add-step"
                  onClick={() => patchEd((x) => ({
                    ...x,
                    conditions: { ...x.conditions, rules: [...(x.conditions?.rules || []), { field: 'status', op: 'is_not', val: 'done' }] },
                  }))}
                >
                  <Icon n="plus" /><span>Add condition</span>
                </button>
              </section>

              {/* STEP 3: THEN (MULTI-STEP ACTION CHAIN) */}
              <section className="va-stage va-stage-then">
                <span className="va-rail-dot accent" aria-hidden="true" />
                <header className="va-stage-h">
                  <span className="va-badge then">Then</span>
                  <em>{editing.actions.length} {editing.actions.length === 1 ? 'step' : 'steps'}</em>
                </header>

                {editing.actions.map((act, ai) => {
                  const updAct = (patch) => patchEd((x) => ({
                    ...x,
                    actions: x.actions.map((a, i) => (i === ai ? { ...a, ...patch } : a)),
                  }));
                  const availActions = ACTION_TYPES.filter((t) => !t.tasksOnly || scope === 'tasks');

                  return (
                    <div key={ai} className="va-act-card">
                      <div className="va-act-head">
                        <span className="va-step-n num">{ai + 1}</span>
                        <AutoPick
                          value={act.type}
                          options={availActions}
                          onChange={(type) => {
                            const defaults = type === 'notify' ? { type, to: scope === 'tasks' ? 'informed' : 'responsible', message: '{{title}} updated by {{actor}}' }
                              : type === 'post_chat' ? { type, channel: 'general', message: '{{title}} — {{status}} (by {{actor}})' }
                                : type === 'send_email' ? { type, to: 'informed', subject: '{{title}}', message: '{{title}} updated by {{actor}}' }
                                  : type === 'update_field' ? { type, field: 'status', mode: 'set', value: 'done' }
                                    : type === 'create_task' ? { type, title: '{{title}}', desc: '', priority: 'medium', status: 'not_started', due_offset: 0, who_mode: 'responsible', who: [] }
                                      : type === 'create_subtask' ? { type, title: 'Review deliverable', who_mode: 'parent', who: [] }
                                        : type === 'create_db_row' ? { type, db_id: dbOpts[0]?.id || '', title: '{{title}}', props: {} }
                                          : { type, message: 'Automated note on {{today}} by {{actor}}' };
                            patchEd((x) => ({ ...x, actions: x.actions.map((a, i) => (i === ai ? defaults : a)) }));
                          }}
                        />
                        {editing.actions.length > 1 && (
                          <button type="button" className="vt-com-del" style={{ marginLeft: 'auto' }} aria-label="Remove action" onClick={() => patchEd((x) => ({ ...x, actions: x.actions.filter((_, i) => i !== ai) }))}>
                            <Icon n="trash" />
                          </button>
                        )}
                      </div>

                      {/* Action-specific body */}
                      {(act.type === 'notify' || act.type === 'send_email') && (
                        <div className="va-act-fields">
                          <div className="va-row">
                            <span className="va-mid">To</span>
                            <AutoPick value={act.to || 'informed'} options={RECIPIENT_MODES} onChange={(to) => updAct({ to })} />
                            {act.to === 'people' && (
                              <PeoplePopover value={act.people || []} align="start" emptyText="Pick teammates" onChange={(people) => updAct({ people })} />
                            )}
                          </div>
                          {act.type === 'send_email' && (
                            <input className="va-inp" placeholder="Email subject…" value={act.subject || ''} onChange={(e) => updAct({ subject: e.target.value })} />
                          )}
                          <textarea className="va-ta" rows={2} placeholder="Message…" value={act.message || ''} onChange={(e) => updAct({ message: e.target.value })} />
                          <TokenBar tokens={tokens} onInsert={(tk) => updAct({ message: `${act.message || ''}${act.message ? ' ' : ''}${tk}` })} />
                        </div>
                      )}

                      {act.type === 'post_chat' && (
                        <div className="va-act-fields">
                          <div className="va-row">
                            <span className="va-mid">Channel</span>
                            <AutoPick
                              value={act.channel || 'general'}
                              options={[
                                { id: 'general', label: 'General Chat' },
                                { id: 'project', label: 'Item’s Project Chat' },
                                { id: 'group', label: 'Specific channel…' },
                              ]}
                              onChange={(channel) => updAct({ channel })}
                            />
                            {act.channel === 'group' && (
                              <AutoPick value={act.group_id || ''} options={chatGroups} placeholder="Pick channel…" onChange={(group_id) => updAct({ group_id })} />
                            )}
                          </div>
                          <textarea className="va-ta" rows={2} placeholder="Chat message…" value={act.message || ''} onChange={(e) => updAct({ message: e.target.value })} />
                          <TokenBar tokens={tokens} onInsert={(tk) => updAct({ message: `${act.message || ''}${act.message ? ' ' : ''}${tk}` })} />
                        </div>
                      )}

                      {act.type === 'update_field' && (
                        <div className="va-act-fields">
                          <div className="va-row">
                            <AutoPick value={act.field || 'status'} options={fields} onChange={(field) => updAct({ field })} />
                            <AutoPick
                              value={act.mode || 'set'}
                              options={[
                                { id: 'set', label: 'Set value' },
                                { id: 'today', label: 'Set to today / now' },
                                { id: 'shift_days', label: 'Shift date by +N days' },
                                { id: 'clear', label: 'Clear field' },
                              ]}
                              onChange={(mode) => updAct({ mode })}
                            />
                            {(act.mode || 'set') === 'set' && (
                              act.field === 'status' ? (
                                <AutoPick value={act.value || 'done'} options={statusOpts.filter((o) => o.id)} onChange={(value) => updAct({ value })} />
                              ) : act.field === 'priority' ? (
                                <AutoPick value={act.value || 'high'} options={PRIORITIES.map((p) => ({ id: p.id, label: p.label }))} onChange={(value) => updAct({ value })} />
                              ) : (act.field === 'who' || act.field === 'inf') ? (
                                <PeoplePopover value={act.people || []} align="start" emptyText="Pick people" onChange={(people) => updAct({ people })} />
                              ) : (
                                <input className="va-inp" placeholder="Value…" value={act.value || ''} onChange={(e) => updAct({ value: e.target.value })} />
                              )
                            )}
                            {act.mode === 'shift_days' && (
                              <input className="va-inp num" type="number" style={{ width: 84 }} value={act.days ?? 1} onChange={(e) => updAct({ days: Number(e.target.value) })} />
                            )}
                          </div>
                        </div>
                      )}

                      {act.type === 'create_task' && (
                        <div className="va-act-fields">
                          <input className="va-inp" placeholder="Task title (supports {{title}})…" value={act.title || ''} onChange={(e) => updAct({ title: e.target.value })} />
                          <div className="va-row">
                            <AutoPick value={act.priority || 'medium'} options={PRIORITIES.map((p) => ({ id: p.id, label: p.label }))} onChange={(priority) => updAct({ priority })} />
                            <AutoPick value={act.g || ''} options={projectOpts} onChange={(g) => updAct({ g })} />
                            <AutoPick
                              value={act.who_mode || 'people'}
                              options={[{ id: 'people', label: 'Assign specific…' }, { id: 'responsible', label: 'Same owner' }, { id: 'admins', label: 'Admins' }]}
                              onChange={(who_mode) => updAct({ who_mode })}
                            />
                            {(act.who_mode || 'people') === 'people' && (
                              <PeoplePopover value={act.who || []} align="start" emptyText="Assign" onChange={(who) => updAct({ who })} />
                            )}
                          </div>
                          <TokenBar tokens={tokens} onInsert={(tk) => updAct({ title: `${act.title || ''}${act.title ? ' ' : ''}${tk}` })} />
                        </div>
                      )}

                      {act.type === 'create_subtask' && (
                        <div className="va-act-fields">
                          <input className="va-inp" placeholder="Subtask title…" value={act.title || ''} onChange={(e) => updAct({ title: e.target.value })} />
                        </div>
                      )}

                      {act.type === 'create_db_row' && (
                        <div className="va-act-fields">
                          <div className="va-row">
                            <span className="va-mid">Database</span>
                            <AutoPick value={act.db_id || ''} options={dbOpts} placeholder="Pick database…" onChange={(db_id) => updAct({ db_id })} />
                          </div>
                          <input className="va-inp" placeholder="Row title (e.g. Due changed: {{title}})…" value={act.title || ''} onChange={(e) => updAct({ title: e.target.value })} />
                          <TokenBar tokens={tokens} onInsert={(tk) => updAct({ title: `${act.title || ''}${act.title ? ' ' : ''}${tk}` })} />
                        </div>
                      )}

                      {act.type === 'add_comment' && (
                        <div className="va-act-fields">
                          <textarea className="va-ta" rows={2} placeholder="Comment text…" value={act.message || ''} onChange={(e) => updAct({ message: e.target.value })} />
                          <TokenBar tokens={tokens} onInsert={(tk) => updAct({ message: `${act.message || ''}${act.message ? ' ' : ''}${tk}` })} />
                        </div>
                      )}
                    </div>
                  );
                })}

                <button
                  type="button"
                  className="va-add-step"
                  onClick={() => patchEd((x) => ({
                    ...x,
                    actions: [...x.actions, { type: 'notify', to: 'informed', message: '{{title}} updated by {{actor}}' }],
                  }))}
                >
                  <Icon n="plus" /><span>Add step</span>
                </button>
              </section>
              </div>

              <footer className="va-ed-foot">
                <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>
                <button type="submit" className="btn orange" disabled={!editing.name.trim() || busy}>
                  {busy ? 'Saving…' : editing.id ? 'Save changes' : 'Activate automation'}
                </button>
              </footer>
            </form>
          ) : tab === 'rules' ? (
            <div className="va-list-wrap">
              {rules.length > 2 && (
                <div className="vp-tree-search va-search">
                  <Icon n="magnifying-glass" />
                  <input value={q} placeholder="Search automations…" onChange={(e) => setQ(e.target.value)} />
                  {q && <button type="button" aria-label="Clear" onClick={() => setQ('')}><Icon n="x" /></button>}
                </div>
              )}

              {testOut && (
                <div className={cx('va-test-res', testOut.status)}>
                  <div className="va-test-h">
                    <strong>{testOut.dry ? 'Dry-run preview' : 'Live test result'} · {testOut.status}</strong>
                    <button type="button" className="vt-com-del" aria-label="Dismiss" onClick={() => setTestOut(null)}><Icon n="x" /></button>
                  </div>
                  <p>{testOut.summary}</p>
                </div>
              )}

              {shownRules.length > 0 ? (
                <div className="va-cards">
                  {shownRules.map((r) => (
                    <article key={r.id} className={cx('va-card', !r.enabled && 'paused')}>
                      <div className="va-card-top">
                        <div className="va-card-t">
                          <strong>{r.name}</strong>
                          <small className="num">
                            {r.run_count > 0 ? `${r.run_count} ${r.run_count === 1 ? 'run' : 'runs'} · Last ${dayName(r.last_run)}` : 'Ready · 0 runs yet'}
                          </small>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={r.enabled}
                          aria-label={r.enabled ? `Pause ${r.name}` : `Activate ${r.name}`}
                          className={cx('vt-sw', r.enabled && 'on')}
                          onClick={() => s.saveAutomation(r.id, { enabled: !r.enabled })}
                        >
                          <i />
                        </button>
                      </div>

                      {/* Monday.com Recipe Sentence */}
                      <div className="va-card-sent">
                        <span className="va-s-when">When</span> {describeTrigger(r.trigger, scope, schema)}
                        {(r.conditions?.rules || []).length > 0 && (
                          <> · <span className="va-s-if">Only if</span> {r.conditions.rules.length} {r.conditions.rules.length === 1 ? 'rule' : 'rules'}</>
                        )}
                        {' '}→ <span className="va-s-then">Then</span> {(r.actions || []).map((a) => describeAction(a)).join(' + ')}
                      </div>

                      <div className="va-card-acts">
                        <button type="button" className="vt-ctl" onClick={() => setEditing(JSON.parse(JSON.stringify(r)))}>
                          <Icon n="pencil-simple" /><span>Edit</span>
                        </button>
                        <button type="button" className="vt-ctl" disabled={busy} onClick={() => runTest(r.id, true)}>
                          Preview
                        </button>
                        <button type="button" className="vt-ctl" disabled={busy} onClick={() => runTest(r.id, false)}>
                          Test run
                        </button>
                        <button
                          type="button"
                          className="vt-com-del"
                          style={{ marginLeft: 'auto' }}
                          aria-label={`Delete ${r.name}`}
                          onClick={() => s.deleteAutomation(r.id, scope, targetId)}
                        >
                          <Icon n="trash" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="va-empty">
                  <h4>No automations yet</h4>
                  <p>Build custom “When this happens → do that” recipes, or install one of Vernacular’s studio rituals in one click.</p>
                  <div className="va-empty-acts">
                    <button type="button" className="btn orange" onClick={openBlank}><Icon n="plus" /><span>Build from scratch</span></button>
                    <button type="button" className="btn" onClick={() => setTab('recipes')}>Browse studio recipes</button>
                  </div>
                </div>
              )}
            </div>
          ) : tab === 'recipes' ? (
            <div className="va-recipes">
              <p className="va-intro">One-click recipes modelled on Vernacular’s studio rituals and Monday.com / Airtable workflows. Customize any step before activating.</p>
              {recipes.map((rec, i) => (
                <div key={i} className="va-rec-card">
                  <div className="va-rec-top">
                    <span className="va-rec-tag">{rec.tag}</span>
                    <strong>{rec.name}</strong>
                    <button type="button" className="vt-ctl pick" onClick={() => installRecipe(rec)}>Use recipe</button>
                  </div>
                  <div className="va-card-sent">
                    <span className="va-s-when">When</span> {describeTrigger(rec.trigger, scope, schema)}
                    {(rec.conditions?.rules || []).length > 0 && <> · <span className="va-s-if">Only if</span> {rec.conditions.rules.length} condition</>}
                    {' '}→ <span className="va-s-then">Then</span> {rec.actions.map((a) => describeAction(a)).join(' + ')}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="va-history">
              {runs.length > 0 ? runs.map((run) => (
                <div key={run.id} className="va-run">
                  <span className={cx('vt-sq', run.status === 'skipped' && 'hollow')} style={{ '--sqc': run.status === 'ok' ? '#07A11C' : run.status === 'error' ? '#F75115' : '#8C887F', width: 8, height: 8 }} />
                  <div className="va-run-b">
                    <div className="va-run-h">
                      <strong>{run.name}</strong>
                      <small className="num">{dayName(run.at)}</small>
                    </div>
                    <p>{run.summary}</p>
                    {run.trigger && <small className="va-run-trig">{run.trigger}</small>}
                  </div>
                </div>
              )) : (
                <div className="va-empty">
                  <h4>No runs logged yet</h4>
                  <p>Every live execution and manual Test Run is recorded here with timestamps and step outcomes.</p>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
