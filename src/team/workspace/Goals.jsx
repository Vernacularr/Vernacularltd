// Vernacular Goal Tracker:
// - Vernacular 2027 top-level company goals (set by CEO/Admin, visible to everyone)
// - Assigned team goals (assigned by CEO/Admin or line manager; visible to owner, assigner & CEO/Admin;
//   teammate updates progress, ticks milestones & posts check-ins while target stays locked to upline/CEO)
// - Strictly private personal goals (100% private to the individual — invisible even to CEO/Admin)
import { useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, HighlightedText, Icon, Rich, cx, dayName, iso, useStore } from './kit.jsx';
import { HoldButton } from '../BrandArt.jsx';
import { ViewControlPopover, buildCalendarMonth, shortDate } from './TaskCells.jsx';
import { EmptyTasks, GlidingTabs } from './Tasks.jsx';
import { HighlightCommentLayer, InlineCommentPopover, InlineCommentsDrawer, MentionInput, groupThreads } from './InlineComments.jsx';

export const GOAL_STATUSES = [
  { id: 'on_track', label: 'On track', color: '#07A11C' },
  { id: 'at_risk', label: 'At risk', color: '#D97706' },
  { id: 'behind', label: 'Behind', color: '#E11D48' },
  { id: 'not_started', label: 'Not started', color: '#8C887F' },
  { id: 'achieved', label: 'Achieved', color: '#07A11C', achieved: true },
];
const GOAL_STATUS_MAP = Object.fromEntries(GOAL_STATUSES.map((x) => [x.id, x]));

export const GOAL_CADENCES = [
  { id: 'monthly', label: 'Monthly', sub: 'Default · Best for annual targets' },
  { id: 'biweekly', label: 'Every 2 weeks', sub: 'Steady sprint cadence' },
  { id: 'weekly', label: 'Weekly', sub: 'High-touch execution' },
  { id: 'quarterly', label: 'Quarterly', sub: 'Executive milestone review' },
  { id: 'none', label: 'No schedule', sub: 'Check in whenever ready' },
];
const CADENCE_MAP = Object.fromEntries(GOAL_CADENCES.map((x) => [x.id, x]));

export const GOAL_METRICS = [
  { id: 'percent', label: 'Percentage', unit: '%', defaultTarget: 100 },
  { id: 'number', label: 'Number', unit: '', defaultTarget: 10 },
  { id: 'currency', label: 'Currency', unit: '₦', defaultTarget: 1000000 },
  { id: 'milestone', label: 'Milestones', unit: 'milestones', defaultTarget: 4 },
];

const CYCLES = ['2027', '2026', '2028', 'all'];

function numFmt(n) {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return '0';
  if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(v % 1_000_000_000 === 0 ? 0 : 1)}B`;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1)}M`;
  return v.toLocaleString('en-NG', { maximumFractionDigits: 1 });
}

export function goalPct(g) {
  if (!g) return 0;
  if (g.metric_type === 'milestone') {
    const ms = Array.isArray(g.milestones) ? g.milestones : [];
    if (ms.length > 0) return Math.round((ms.filter((m) => m.done).length / ms.length) * 100);
  }
  const start = Number(g.start ?? 0);
  const target = Number(g.target ?? 100);
  const cur = Number(g.current ?? 0);
  if (target === start) return cur >= target ? 100 : 0;
  const raw = ((cur - start) / (target - start)) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function formatGoalMetric(g) {
  if (!g) return '0%';
  if (g.metric_type === 'percent') return `${Math.round(Number(g.current ?? 0))}%`;
  if (g.metric_type === 'milestone') {
    const ms = Array.isArray(g.milestones) ? g.milestones : [];
    const done = ms.filter((m) => m.done).length;
    return `${done} / ${ms.length || Number(g.target ?? 0)} milestones`;
  }
  const unit = g.unit || '';
  if (g.metric_type === 'currency' || unit === '₦' || unit === '$' || unit === '£' || unit === '€') {
    const sym = unit || '₦';
    return `${sym}${numFmt(g.current)} / ${sym}${numFmt(g.target)}`;
  }
  return `${numFmt(g.current)} / ${numFmt(g.target)}${unit ? ` ${unit}` : ''}`;
}

export function formatValueOnly(g, val) {
  if (!g) return String(val ?? 0);
  if (g.metric_type === 'percent') return `${Math.round(Number(val ?? 0))}%`;
  const unit = g.unit || '';
  if (g.metric_type === 'currency' || unit === '₦' || unit === '$' || unit === '£' || unit === '€') {
    return `${unit || '₦'}${numFmt(val)}`;
  }
  return `${numFmt(val)}${unit ? ` ${unit}` : ''}`;
}

function isCheckinDue(g) {
  if (!g || g.status === 'achieved' || g.cadence === 'none' || !g.next_checkin) return false;
  return g.next_checkin <= iso();
}

function GoalStatusPill({ status }) {
  const st = GOAL_STATUS_MAP[status] || GOAL_STATUS_MAP.on_track;
  return (
    <span className={cx('vgl-st-pill', `is-${st.id}`)} style={{ '--gst': st.color }}>
      <i aria-hidden="true" />
      <span>{st.label}</span>
    </span>
  );
}

// ── Custom @base-ui/react Popovers (Zero native <select> or <input type="date">) ──
function GoalDatePopover({ value, onChange, placeholder = 'Set target date', align = 'start', disabled = false }) {
  const [open, setOpen] = useState(false);
  const today = iso();
  const base = value || `${new Date().getFullYear() + 1}-12-31`;
  const [ym, setYm] = useState(() => ({ y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 }));
  const cal = useMemo(() => buildCalendarMonth(ym.y, ym.m), [ym.y, ym.m]);

  const shift = (delta) => setYm((p) => {
    const d = new Date(Date.UTC(p.y, p.m + delta, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  });

  const pick = (ymd) => { onChange(ymd); setOpen(false); };
  const presets = [
    { label: 'Q1 2027', ymd: '2027-03-31' },
    { label: 'Q2 2027', ymd: '2027-06-30' },
    { label: 'Q3 2027', ymd: '2027-09-30' },
    { label: 'End 2027', ymd: '2027-12-31' },
  ];

  const triggerLabel = value
    ? new Date(`${value}T12:00:00+01:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : placeholder;

  if (disabled) {
    return <span className="vgl-locked-val num">{triggerLabel}</span>;
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => {
      setOpen(o);
      if (o) {
        const b = value || '2027-12-31';
        setYm({ y: Number(b.slice(0, 4)), m: Number(b.slice(5, 7)) - 1 });
      }
    }}>
      <Popover.Trigger className={cx('vt-ctl', value && 'pick')}>
        <span className="num">{triggerLabel}</span>
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align={align} sideOffset={6} collisionPadding={10} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-date-pop">
            <div className="vt-cal-presets">
              {presets.map((pr) => (
                <button key={pr.ymd} type="button" className={cx('vt-cal-pre', value === pr.ymd && 'on')} onClick={() => pick(pr.ymd)}>
                  {pr.label}
                </button>
              ))}
            </div>
            <div className="vt-cal-head">
              <button type="button" className="vt-ic-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon n="caret-left" /></button>
              <strong>{cal.label}</strong>
              <button type="button" className="vt-ic-btn" aria-label="Next month" onClick={() => shift(1)}><Icon n="caret-right" /></button>
            </div>
            <div className="vt-cal-dow">
              {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <span key={d}>{d}</span>)}
            </div>
            <div className="vt-cal-grid">
              {cal.cells.map((c) => (
                <button
                  key={c.ymd}
                  type="button"
                  className={cx('vt-cal-day num', !c.cur && 'out', c.ymd === today && 'today', c.ymd === value && 'on')}
                  onClick={() => pick(c.ymd)}
                >
                  {c.day}
                </button>
              ))}
            </div>
            {value && (
              <div className="vt-cal-foot">
                <button type="button" className="vt-cal-clr" onClick={() => pick('')}>Clear date</button>
              </div>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function SingleTeammatePopover({ value, onChange, placeholder = 'Choose teammate', align = 'start', excludeMe = false }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return s.team
      .filter((p) => (!excludeMe || p.e !== s.me) && (!needle || p.name.toLowerCase().includes(needle) || p.e.toLowerCase().includes(needle)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [s.team, s.me, excludeMe, q]);
  const chosen = value ? s.person(value) : null;

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(''); }}>
      <Popover.Trigger className={cx('vt-ctl vgl-pick-btn', chosen && 'pick')}>
        {chosen ? <><Av p={chosen} size={18} status={false} /><span className="trunc">{chosen.name}</span></> : <span>{placeholder}</span>}
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align={align} sideOffset={6} collisionPadding={10} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-people-pop">
            <div className="vt-pop-search">
              <Icon n="magnifying-glass" />
              <input value={q} placeholder="Search teammate…" onChange={(e) => setQ(e.target.value)} autoFocus />
            </div>
            <div className="vt-pop-list">
              {list.map((p) => (
                <button
                  key={p.e}
                  type="button"
                  className={cx('vt-pop-item', value === p.e && 'selected')}
                  onClick={() => { onChange(p.e); setOpen(false); }}
                >
                  <Av p={p} size={20} status={false} />
                  <span className="trunc">{p.name}</span>
                  {value === p.e && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
              {list.length === 0 && <div className="vt-pop-empty">No teammate matches</div>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function OptionPopover({ value, options, onChange, placeholder = 'Choose…', align = 'start' }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.id === value);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl vgl-pick-btn', cur && cur.id !== '' && 'pick')}>
        {cur?.color && <span className="vgl-opt-dot" style={{ background: cur.color }} aria-hidden="true" />}
        <span className="trunc">{cur ? cur.label : placeholder}</span>
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align={align} sideOffset={6} collisionPadding={10} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vgl-opt-pop">
            {options.map((o) => (
              <button
                key={o.id}
                type="button"
                className={cx('vt-pop-item vgl-opt-item', value === o.id && 'selected')}
                onClick={() => { onChange(o.id); setOpen(false); }}
              >
                {o.color && <span className="vgl-opt-dot" style={{ background: o.color }} aria-hidden="true" />}
                <span className="vgl-opt-tx">
                  <strong className="trunc">{o.label}</strong>
                  {o.sub && <small>{o.sub}</small>}
                </span>
                {value === o.id && <Icon n="check" className="vt-pop-ck" />}
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── New Goal Modal (Personal Private / Assign Team Goal / Vernacular 2027 Goal) ──
function NewGoalDialog({ defaultKind = 'personal', defaultCycle = '2027', defaultParent = '', onClose, onCreated }) {
  const s = useStore();
  const canAssign = s.admin || s.manager;
  const canCompany = s.admin;

  const initialKind = defaultKind === 'company' && !canCompany
    ? 'personal'
    : defaultKind === 'assigned' && !canAssign
      ? 'personal'
      : defaultKind;

  const [kind, setKind] = useState(initialKind);
  const [cycle, setCycle] = useState(defaultCycle === 'all' ? '2027' : defaultCycle);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [owner, setOwner] = useState(() => {
    const other = s.team.find((p) => p.e !== s.me);
    return other ? other.e : s.me;
  });
  const [parent, setParent] = useState(defaultParent || '');
  const [metricType, setMetricType] = useState('percent');
  const [target, setTarget] = useState('100');
  const [unit, setUnit] = useState('%');
  const [due, setDue] = useState('2027-12-31');
  const [cadence, setCadence] = useState('monthly');
  const [milestones, setMilestones] = useState([]);
  const [msDraft, setMsDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const companyGoals = useMemo(
    () => (s.goals || []).filter((g) => g.kind === 'company' && (cycle === 'all' || g.cycle === cycle)),
    [s.goals, cycle],
  );
  const parentOptions = useMemo(() => [
    { id: '', label: 'Standalone goal', sub: 'Not linked to a 2027 company goal' },
    ...companyGoals.map((g) => ({ id: g.id, label: g.title, sub: `Vernacular ${g.cycle} · ${goalPct(g)}%` })),
  ], [companyGoals]);

  const pickMetric = (mId) => {
    const m = GOAL_METRICS.find((x) => x.id === mId) || GOAL_METRICS[0];
    setMetricType(m.id);
    setUnit(m.unit);
    if (m.id === 'percent') setTarget('100');
    else if (m.id === 'currency') setTarget('10000000');
    else if (m.id === 'number') setTarget('10');
    else setTarget(String(milestones.length || 4));
  };

  const addMilestone = () => {
    const clean = msDraft.trim();
    if (!clean) return;
    setMilestones((prev) => [...prev, { id: `tmp_${Date.now()}_${prev.length}`, title: clean, done: false }]);
    setMsDraft('');
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    if (kind === 'assigned' && !owner) { s.say('Pick a teammate to assign this goal to'); return; }
    setBusy(true);
    const out = await s.saveGoal(null, {
      kind,
      cycle,
      title: title.trim(),
      desc: desc.trim(),
      owner: kind === 'personal' ? s.me : kind === 'company' ? s.me : owner,
      parent: kind === 'company' ? null : (parent || null),
      metric_type: metricType,
      start: 0,
      target: metricType === 'milestone' ? Math.max(1, milestones.length) : Number(target || 100),
      current: 0,
      unit: metricType === 'percent' ? '%' : metricType === 'milestone' ? 'milestones' : unit.trim(),
      due: due || null,
      cadence: cadence || 'monthly',
      milestones: milestones.map((m) => ({ title: m.title, done: false })),
    });
    setBusy(false);
    if (out) {
      s.say(
        kind === 'company' ? `Vernacular ${cycle} goal published`
          : kind === 'assigned' ? `Assigned goal to ${s.first(owner)}`
            : 'Private personal goal saved',
      );
      onCreated?.(out);
      onClose();
    }
  };

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <div className="vt-modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="vt-modal vgl-modal" role="dialog" aria-modal="true" aria-labelledby="nglT">
        <form onSubmit={submit} className="vgl-modal-form">
          <div className="phed-head">
            <div>
              <h2 id="nglT">Set a new goal</h2>
              <p>
                {kind === 'company'
                  ? `Top-level Vernacular ${cycle} north star — visible to the entire team.`
                  : kind === 'assigned'
                    ? 'Visible to the teammate, you, and CEO/Admin. Target stays locked to upline & CEO.'
                    : '100% private to you — nobody else (not even CEO or admins) can see this goal.'}
              </p>
            </div>
            <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>

          <div className="vt-modal-body vgl-modal-body">
            {/* Mode Switcher */}
            <div className="vgl-kind-seg" role="radiogroup" aria-label="Goal type">
              <button type="button" role="radio" aria-checked={kind === 'personal'} className={cx('vgl-kind-opt', kind === 'personal' && 'on')} onClick={() => setKind('personal')}>
                <Icon n="lock-simple" />
                <span>
                  <strong>Personal</strong>
                  <small>Only you</small>
                </span>
              </button>
              {canAssign && (
                <button type="button" role="radio" aria-checked={kind === 'assigned'} className={cx('vgl-kind-opt', kind === 'assigned' && 'on')} onClick={() => setKind('assigned')}>
                  <Icon n="users-three" />
                  <span>
                    <strong>Assign to teammate</strong>
                    <small>You, owner &amp; CEO</small>
                  </span>
                </button>
              )}
              {canCompany && (
                <button type="button" role="radio" aria-checked={kind === 'company'} className={cx('vgl-kind-opt', kind === 'company' && 'on')} onClick={() => setKind('company')}>
                  <Icon n="target" />
                  <span>
                    <strong>Vernacular {cycle}</strong>
                    <small>Company-wide</small>
                  </span>
                </button>
              )}
            </div>

            <input
              className="vt-modal-title"
              autoFocus
              maxLength={200}
              placeholder={
                kind === 'company' ? 'e.g. Grow studio retainer revenue to ₦250M in 2027'
                  : kind === 'assigned' ? 'e.g. Close 8 retained brand & Chorus clients in Q1–Q2'
                    : 'e.g. Ship 2 case studies and master motion direction'
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />

            <textarea
              className="vt-notes"
              rows={2}
              maxLength={6000}
              placeholder="Success criteria, context, or why this goal matters…"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />

            <div className="vgl-form-grid">
              {kind === 'assigned' && (
                <div className="vgl-field">
                  <span className="sl">Assign to teammate</span>
                  <SingleTeammatePopover value={owner} onChange={setOwner} placeholder="Choose teammate" />
                </div>
              )}

              {kind !== 'company' && companyGoals.length > 0 && (
                <div className="vgl-field">
                  <span className="sl">Aligns to Vernacular {cycle} goal</span>
                  <OptionPopover value={parent} options={parentOptions} onChange={setParent} placeholder="Standalone goal" />
                </div>
              )}

              <div className="vgl-field">
                <span className="sl">Cycle</span>
                <OptionPopover
                  value={cycle}
                  options={[{ id: '2027', label: '2027' }, { id: '2026', label: '2026' }, { id: '2028', label: '2028' }]}
                  onChange={setCycle}
                />
              </div>

              <div className="vgl-field">
                <span className="sl">Target date</span>
                <GoalDatePopover value={due} onChange={setDue} />
              </div>

              <div className="vgl-field">
                <span className="sl">Check-in cadence</span>
                <OptionPopover value={cadence} options={GOAL_CADENCES} onChange={setCadence} />
              </div>
            </div>

            {/* Target Measurement */}
            <div className="vgl-field">
              <span className="sl">How progress is measured</span>
              <div className="vgl-metric-row">
                <div className="vgl-seg-pills">
                  {GOAL_METRICS.map((m) => (
                    <button key={m.id} type="button" className={cx('vt-tag-tog', metricType === m.id && 'on')} onClick={() => pickMetric(m.id)}>
                      {m.label}
                    </button>
                  ))}
                </div>
                {(metricType === 'number' || metricType === 'currency') && (
                  <div className="vgl-num-pair">
                    <input
                      className="inp vgl-num-inp num"
                      type="number"
                      min="1"
                      step="any"
                      aria-label="Target number"
                      placeholder="Target"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    />
                    <input
                      className="inp vgl-unit-inp"
                      maxLength={24}
                      aria-label="Unit"
                      placeholder={metricType === 'currency' ? '₦' : 'unit (e.g. clients)'}
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Initial Milestones */}
            <div className="vgl-field">
              <span className="sl">
                Milestones <small>({kind === 'assigned' ? 'optional — teammate can tick these off' : 'optional'})</small>
              </span>
              {milestones.length > 0 && (
                <div className="vgl-ms-draft-list">
                  {milestones.map((m, idx) => (
                    <div key={m.id} className="vgl-ms-draft">
                      <span className="num vgl-ms-idx">{idx + 1}.</span>
                      <span className="trunc">{m.title}</span>
                      <button type="button" className="vt-ic-btn" aria-label="Remove milestone" onClick={() => setMilestones((prev) => prev.filter((x) => x.id !== m.id))}>
                        <Icon n="x" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="vgl-ms-add-row">
                <input
                  className="inp"
                  maxLength={160}
                  placeholder="Add a milestone and press Enter…"
                  value={msDraft}
                  onChange={(e) => setMsDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addMilestone(); } }}
                />
                <button type="button" className="btn" disabled={!msDraft.trim()} onClick={addMilestone}>Add</button>
              </div>
            </div>
          </div>

          <footer>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn orange" disabled={!title.trim() || busy}>
              {busy ? 'Saving…' : kind === 'company' ? `Publish ${cycle} goal` : kind === 'assigned' ? 'Assign goal' : 'Save personal goal'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

// ── Goal Card (Calm, Architectural, Scannable) ──
function GoalCard({ goal, parentMap, onOpen, showOwner = false }) {
  const s = useStore();
  const pct = goalPct(goal);
  const dueCheckin = isCheckinDue(goal);
  const st = GOAL_STATUS_MAP[goal.status] || GOAL_STATUS_MAP.on_track;
  const parentGoal = goal.parent ? parentMap[goal.parent] : null;
  const ms = Array.isArray(goal.milestones) ? goal.milestones : [];
  const msDone = ms.filter((m) => m.done).length;
  const cad = CADENCE_MAP[goal.cadence] || CADENCE_MAP.monthly;

  return (
    <article
      className={cx('vgl-card', `is-${goal.kind}`, goal.status === 'achieved' && 'is-done')}
      data-cm-type="goal"
      data-cm-target={goal.id}
      data-cm-label={goal.title}
      onClick={() => onOpen(goal.id, false)}
    >
      <div className="vgl-card-top">
        <div className="vgl-card-badges">
          <GoalStatusPill status={goal.status} />
          {goal.kind === 'company' && <span className="vgl-tag is-co">Vernacular {goal.cycle}</span>}
          {goal.kind === 'personal' && (
            <span className="vgl-tag is-priv"><Icon n="lock-simple" /><span>Only you</span></span>
          )}
          {goal.kind === 'assigned' && goal.assigned_by && (
            <span className="vgl-tag is-asg">
              <Icon n="lock-simple" />
              <span>Set by {s.first(goal.assigned_by)}</span>
            </span>
          )}
          {parentGoal && (
            <span className="vgl-tag is-link" title={`Aligned to ${parentGoal.title}`}>
              <span className="trunc">↑ {parentGoal.title}</span>
            </span>
          )}
        </div>
        <div className="vgl-card-right" onClick={(e) => e.stopPropagation()}>
          {showOwner && (
            <span className="vgl-owner-chip" title={s.person(goal.owner).name}>
              <Av p={s.person(goal.owner)} size={20} status={false} />
              <span className="trunc">{s.first(goal.owner)}</span>
            </span>
          )}
          {goal.can_update_progress && goal.status !== 'achieved' && (
            <button type="button" className="vt-ctl vgl-chk-btn" onClick={() => onOpen(goal.id, true)}>
              <span>Check in</span>
            </button>
          )}
        </div>
      </div>

      <h4 className="vgl-card-title">{goal.title}</h4>
      {goal.desc && <p className="vgl-card-desc">{goal.desc}</p>}

      <div className="vgl-prog-row">
        <div className="vgl-bar" aria-label={`${pct}% progress`}>
          <div className="vgl-bar-fill" style={{ width: `${pct}%`, background: st.color }} />
        </div>
        <div className="vgl-prog-nums num">
          <strong>{pct}%</strong>
          <span>{formatGoalMetric(goal)}</span>
        </div>
      </div>

      <div className="vgl-card-foot">
        <div className="vgl-foot-meta">
          {goal.due && (
            <span className={cx('num', goal.due < iso() && goal.status !== 'achieved' && 'late')}>
              Due {shortDate(goal.due)}
            </span>
          )}
          {goal.cadence !== 'none' && (
            <span className={cx('vgl-cad-chip', dueCheckin && 'is-due')}>
              {dueCheckin ? 'Check-in due' : `${cad.label} check-in`}
              {goal.next_checkin && !dueCheckin ? ` · ${shortDate(goal.next_checkin)}` : ''}
            </span>
          )}
          {ms.length > 0 && <span className="num">{msDone}/{ms.length} milestones</span>}
          {goal.kind === 'company' && goal.aligned_count > 0 && (
            <span className="num vgl-aligned-chip">{goal.aligned_count} aligned {goal.aligned_count === 1 ? 'goal' : 'goals'}</span>
          )}
          {goal.checkins_count > 0 && (
            <span className="num">{goal.checkins_count} {goal.checkins_count === 1 ? 'check-in' : 'check-ins'}</span>
          )}
        </div>
        {goal.latest_checkin?.note && (
          <span className="vgl-last-note trunc">
            {s.first(goal.latest_checkin.u)}: “{s.decode(goal.latest_checkin.note)}”
          </span>
        )}
      </div>
    </article>
  );
}

// ── Main Goal Tracker View (v = 'goals') ──
export function GoalsHub({ onOpenGoal, triggerNew = 0, onClearTrigger }) {
  const s = useStore();
  const canTeamTab = s.admin || s.manager;
  const [tab, setTab] = useState('mine');
  const [cycle, setCycle] = useState('2027');
  const [statusFilter, setStatusFilter] = useState('all');
  const [personFilter, setPersonFilter] = useState('all');
  const [q, setQ] = useState('');
  const [newModal, setNewModal] = useState(null); // null | { kind, parent? }

  useEffect(() => {
    if (s.goals === null) s.loadGoals();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (triggerNew > 0) {
      setNewModal({ kind: tab === 'company' && s.admin ? 'company' : tab === 'team' && canTeamTab ? 'assigned' : 'personal' });
      onClearTrigger?.();
    }
  }, [triggerNew]); // eslint-disable-line react-hooks/exhaustive-deps

  const allGoals = s.goals || [];
  const inCycle = useMemo(
    () => (cycle === 'all' ? allGoals : allGoals.filter((g) => g.cycle === cycle)),
    [allGoals, cycle],
  );
  const parentMap = useMemo(
    () => Object.fromEntries(allGoals.filter((g) => g.kind === 'company').map((g) => [g.id, g])),
    [allGoals],
  );

  const matches = (g) => {
    if (statusFilter !== 'all' && g.status !== statusFilter) return false;
    if (q.trim()) {
      const n = q.trim().toLowerCase();
      if (!g.title.toLowerCase().includes(n) && !(g.desc || '').toLowerCase().includes(n) && !s.person(g.owner).name.toLowerCase().includes(n)) {
        return false;
      }
    }
    return true;
  };

  const myAssigned = useMemo(() => inCycle.filter((g) => g.kind === 'assigned' && g.owner === s.me && matches(g)), [inCycle, s.me, statusFilter, q]);
  const myPersonal = useMemo(() => inCycle.filter((g) => g.kind === 'personal' && g.owner === s.me && matches(g)), [inCycle, s.me, statusFilter, q]);
  const companyGoals = useMemo(() => inCycle.filter((g) => g.kind === 'company' && matches(g)), [inCycle, statusFilter, q]);
  const teamGoals = useMemo(
    () => inCycle.filter((g) => g.kind === 'assigned' && (personFilter === 'all' || g.owner === personFilter) && matches(g)),
    [inCycle, personFilter, statusFilter, q],
  );

  const myTotal = inCycle.filter((g) => (g.kind === 'personal' || (g.kind === 'assigned' && g.owner === s.me))).length;
  const companyTotal = inCycle.filter((g) => g.kind === 'company').length;
  const teamTotal = inCycle.filter((g) => g.kind === 'assigned').length;

  const activeList = tab === 'company' ? companyGoals : tab === 'team' ? teamGoals : [...myAssigned, ...myPersonal];
  const avgPct = activeList.length ? Math.round(activeList.reduce((acc, g) => acc + goalPct(g), 0) / activeList.length) : 0;
  const dueCount = activeList.filter(isCheckinDue).length;
  const riskCount = activeList.filter((g) => g.status === 'at_risk' || g.status === 'behind').length;
  const doneCount = activeList.filter((g) => g.status === 'achieved').length;

  const tabItems = [
    { id: 'mine', label: 'My Goals', count: myTotal },
    { id: 'company', label: cycle === 'all' ? 'Vernacular Goals' : `Vernacular ${cycle}`, count: companyTotal },
    ...(canTeamTab ? [{ id: 'team', label: 'Team Goals', count: teamTotal }] : []),
  ];

  const cycleOpts = CYCLES.map((c) => ({ id: c, label: c === 'all' ? 'All cycles' : `Cycle ${c}` }));
  const statusOpts = [{ id: 'all', label: 'All statuses' }, ...GOAL_STATUSES.map((x) => ({ id: x.id, label: x.label }))];
  const peopleOpts = [
    { id: 'all', label: 'All teammates' },
    ...s.team.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ id: p.e, label: p.name })),
  ];

  return (
    <div className="vt-screen">
      {/* Top View & Filter Bar */}
      <div className="vt-vbar vgl-vbar">
        <GlidingTabs items={tabItems} value={tab} onChange={setTab} label="Goal Tracker views" />
        <div className="vt-ctls">
          <div className="vgl-search">
            <Icon n="magnifying-glass" />
            <input value={q} placeholder="Filter goals…" aria-label="Filter goals" onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')}><Icon n="x" /></button>}
          </div>
          <ViewControlPopover label="Cycle" value={cycle} defaultValue="2027" options={cycleOpts} onChange={setCycle} clearable={false} />
          <ViewControlPopover label="Status" value={statusFilter} defaultValue="all" options={statusOpts} onChange={setStatusFilter} />
          {tab === 'team' && canTeamTab && (
            <ViewControlPopover label="Teammate" value={personFilter} defaultValue="all" options={peopleOpts} onChange={setPersonFilter} />
          )}
        </div>
      </div>

      <div className="vt-canvas vgl-canvas">
        <div className="vgl-wrap">
          {/* Calm Hairline Telemetry Strip */}
          <section className="vgl-kpis" aria-label="Goal summary">
            <div className="vgl-kpi">
              <span className="vgl-kpi-l">{tab === 'company' ? `Vernacular ${cycle === 'all' ? '' : cycle} objectives` : tab === 'team' ? 'Company-assigned goals' : 'Your active & tracked goals'}</span>
              <strong className="num">{activeList.length}</strong>
            </div>
            <div className="vgl-kpi">
              <span className="vgl-kpi-l">Average progress</span>
              <strong className="num">{avgPct}%</strong>
            </div>
            <div className="vgl-kpi">
              <span className="vgl-kpi-l">{tab === 'company' ? 'Achieved' : 'Needs attention'}</span>
              <strong className={cx('num', tab !== 'company' && riskCount > 0 && 'is-warn')}>
                {tab === 'company' ? doneCount : riskCount}
              </strong>
            </div>
            <div className="vgl-kpi">
              <span className="vgl-kpi-l">Check-ins due</span>
              <strong className={cx('num', dueCount > 0 && 'is-accent')}>{dueCount}</strong>
            </div>
          </section>

          {/* ── TAB 1: MY GOALS (Assigned to me + Strictly Private Personal Goals) ── */}
          {tab === 'mine' && (
            <div className="vgl-sections">
              <section className="vgl-sec">
                <header className="vgl-sec-h">
                  <div>
                    <h3>Assigned to me <em className="num">{myAssigned.length}</em></h3>
                    <p>Set by the CEO or your upline. Targets stay locked — update your progress, tick milestones, and post check-ins.</p>
                  </div>
                  {canTeamTab && (
                    <button type="button" className="vt-ctl pick" onClick={() => setNewModal({ kind: 'assigned' })}>
                      <Icon n="plus" /><span>Assign team goal</span>
                    </button>
                  )}
                </header>
                {myAssigned.length > 0 ? (
                  <div className="vgl-grid">
                    {myAssigned.map((g) => <GoalCard key={g.id} goal={g} parentMap={parentMap} onOpen={onOpenGoal} />)}
                  </div>
                ) : (
                  <div className="vgl-empty-band">
                    <p>No company targets have been assigned to you for {cycle === 'all' ? 'any cycle' : cycle} yet.</p>
                  </div>
                )}
              </section>

              <section className="vgl-sec">
                <header className="vgl-sec-h">
                  <div>
                    <h3 className="vgl-priv-h">
                      <Icon n="lock-simple" />
                      <span>Private Personal Goals</span>
                      <em className="num">{myPersonal.length}</em>
                    </h3>
                    <p>100% private to you. Nobody else — not even your upline, CEO, or admins — can view or edit these.</p>
                  </div>
                  <button type="button" className="btn dark" onClick={() => setNewModal({ kind: 'personal' })}>
                    <Icon n="plus" /><span>Add personal goal</span>
                  </button>
                </header>
                {myPersonal.length > 0 ? (
                  <div className="vgl-grid">
                    {myPersonal.map((g) => <GoalCard key={g.id} goal={g} parentMap={parentMap} onOpen={onOpenGoal} />)}
                  </div>
                ) : (
                  <div className="vgl-empty-band">
                    <p>Set your own private growth targets for {cycle === 'all' ? 'the year' : cycle} — completely separate from company-assigned goals.</p>
                    <button type="button" className="vt-ctl pick" onClick={() => setNewModal({ kind: 'personal' })}>
                      <Icon n="plus" /><span>Create private goal</span>
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ── TAB 2: VERNACULAR 2027 COMPANY GOALS ── */}
          {tab === 'company' && (
            <section className="vgl-sec">
              <header className="vgl-sec-h">
                <div>
                  <h3>Vernacular {cycle === 'all' ? 'Company' : cycle} North Stars <em className="num">{companyGoals.length}</em></h3>
                  <p>Top-level company objectives set by the CEO so every person knows what Vernacular is pushing for.</p>
                </div>
                {s.admin && (
                  <button type="button" className="btn orange" onClick={() => setNewModal({ kind: 'company' })}>
                    <Icon n="plus" /><span>Set {cycle === 'all' ? '2027' : cycle} goal</span>
                  </button>
                )}
              </header>
              {companyGoals.length > 0 ? (
                <div className="vgl-company-list">
                  {companyGoals.map((g) => (
                    <GoalCard key={g.id} goal={g} parentMap={parentMap} onOpen={onOpenGoal} />
                  ))}
                </div>
              ) : (
                <EmptyTasks
                  title={`No Vernacular ${cycle === 'all' ? 'company' : cycle} goals set yet`}
                  text={s.admin ? `Set the top-level Vernacular ${cycle === 'all' ? '2027' : cycle} objectives so team goals can roll up directly to them.` : 'When the CEO publishes the Vernacular 2027 company goals, they will appear here.'}
                />
              )}
            </section>
          )}

          {/* ── TAB 3: TEAM GOALS (CEO/Admin sees all company-assigned; Line Manager sees theirs) ── */}
          {tab === 'team' && canTeamTab && (
            <section className="vgl-sec">
              <header className="vgl-sec-h">
                <div>
                  <h3>Team Goals <em className="num">{teamGoals.length}</em></h3>
                  <p>
                    {s.admin
                      ? 'Executive view: every company-assigned goal across Vernacular. Individual personal goals remain 100% private.'
                      : 'Goals you have assigned to your team. Individual personal goals remain 100% private.'}
                  </p>
                </div>
                <button type="button" className="btn orange" onClick={() => setNewModal({ kind: 'assigned' })}>
                  <Icon n="plus" /><span>Assign goal</span>
                </button>
              </header>
              {teamGoals.length > 0 ? (
                <div className="vgl-grid">
                  {teamGoals.map((g) => <GoalCard key={g.id} goal={g} parentMap={parentMap} onOpen={onOpenGoal} showOwner />)}
                </div>
              ) : (
                <EmptyTasks
                  title="No team goals match this view"
                  text="Assign a goal to any teammate and pick a check-in cadence (defaults to monthly)."
                />
              )}
            </section>
          )}
        </div>
      </div>

      {newModal && (
        <NewGoalDialog
          defaultKind={newModal.kind}
          defaultCycle={cycle}
          defaultParent={newModal.parent || ''}
          onClose={() => setNewModal(null)}
          onCreated={(created) => {
            if (created.kind === 'company') setTab('company');
            else if (created.kind === 'assigned' && created.owner !== s.me && canTeamTab) setTab('team');
            else setTab('mine');
            onOpenGoal(created.id, false);
          }}
        />
      )}
    </div>
  );
}

// ── Goal Detail Side-Peek Drawer (Progress, Locked Targets, Milestones, Check-ins & Inline Comments) ──
export function GoalPeek({ id, focusCheckin = false, onOpenGoal, onClose }) {
  const s = useStore();
  const detail = s.goalDetails[id];
  const goal = detail?.goal || (s.goals || []).find((g) => g.id === id) || null;
  const checkins = detail?.checkins || [];
  const aligned = detail?.aligned || [];

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [quickVal, setQuickVal] = useState('');
  const [chkOpen, setChkOpen] = useState(!!focusCheckin);
  const [chkStatus, setChkStatus] = useState('on_track');
  const [chkVal, setChkVal] = useState('');
  const [chkNote, setChkNote] = useState('');
  const [msAdd, setMsAdd] = useState('');
  const [busy, setBusy] = useState(false);
  const chkRef = useRef(null);

  useEffect(() => {
    s.loadGoalDetail(id);
    s.loadInlineComments('goal', id);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!goal) return;
    setQuickVal(String(goal.current ?? 0));
    setChkVal(String(goal.current ?? 0));
    setChkStatus(goal.status || 'on_track');
  }, [goal?.id, goal?.current, goal?.status]);

  useEffect(() => {
    if (focusCheckin) {
      setChkOpen(true);
      setTimeout(() => chkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 120);
    }
  }, [focusCheckin, id]);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !commentsOpen && !document.querySelector('dialog[open]')) onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose, commentsOpen]);

  const companyGoals = useMemo(
    () => (s.goals || []).filter((g) => g.kind === 'company' && g.id !== id),
    [s.goals, id],
  );
  const parentGoal = goal?.parent ? (s.goals || []).find((g) => g.id === goal.parent) : null;
  const openComments = groupThreads(s.getInlineComments('goal', id)).filter((t) => !t.resolved).length;

  const startEdit = () => {
    if (!goal) return;
    setForm({
      title: goal.title,
      desc: goal.desc || '',
      owner: goal.owner,
      parent: goal.parent || '',
      cycle: goal.cycle || '2027',
      metric_type: goal.metric_type || 'percent',
      target: String(goal.target ?? 100),
      unit: goal.unit || '',
      due: goal.due || '',
      cadence: goal.cadence || 'monthly',
    });
    setEditing(true);
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    if (!form?.title?.trim() || busy) return;
    setBusy(true);
    const out = await s.saveGoal(goal.id, {
      title: form.title.trim(),
      desc: form.desc.trim(),
      ...(goal.kind === 'assigned' ? { owner: form.owner } : {}),
      ...(goal.kind !== 'company' ? { parent: form.parent || null } : {}),
      cycle: form.cycle,
      metric_type: form.metric_type,
      target: Number(form.target || 100),
      unit: form.metric_type === 'percent' ? '%' : form.metric_type === 'milestone' ? 'milestones' : form.unit.trim(),
      due: form.due || null,
      cadence: form.cadence || 'monthly',
    });
    setBusy(false);
    if (out) { setEditing(false); s.say('Goal target updated'); }
  };

  const updateStatus = async (nextStatus) => {
    if (!goal?.can_update_progress || nextStatus === goal.status) return;
    const patch = { status: nextStatus };
    if (nextStatus === 'achieved' && goal.metric_type === 'percent' && Number(goal.current) < 100) patch.current = 100;
    await s.saveGoal(goal.id, patch);
  };

  const saveProgressNumber = async () => {
    if (!goal?.can_update_progress) return;
    const num = Number(quickVal);
    if (!Number.isFinite(num) || num === Number(goal.current)) return;
    const out = await s.saveGoal(goal.id, { current: num });
    if (out) s.say('Progress updated');
  };

  const toggleMilestone = async (msId) => {
    if (!goal?.can_update_progress) return;
    const next = (goal.milestones || []).map((m) => (m.id === msId ? { ...m, done: !m.done } : m));
    await s.saveGoal(goal.id, { milestones: next });
  };

  const addMilestone = async (e) => {
    e.preventDefault();
    if (!goal?.can_edit_target || !msAdd.trim() || busy) return;
    setBusy(true);
    const next = [...(goal.milestones || []), { title: msAdd.trim(), done: false }];
    const out = await s.saveGoal(goal.id, { milestones: next });
    setBusy(false);
    if (out) setMsAdd('');
  };

  const removeMilestone = async (msId) => {
    if (!goal?.can_edit_target) return;
    const next = (goal.milestones || []).filter((m) => m.id !== msId);
    await s.saveGoal(goal.id, { milestones: next });
  };

  const postCheckin = async (e) => {
    e?.preventDefault?.();
    if (!goal?.can_update_progress || busy) return;
    const note = typeof e === 'string' ? e : chkNote;
    setBusy(true);
    const out = await s.checkinGoal(goal.id, {
      status: chkStatus,
      value: goal.metric_type === 'milestone' ? goal.current : Number(chkVal),
      note,
    });
    setBusy(false);
    if (out) {
      setChkNote('');
      setChkOpen(false);
      s.say('Check-in logged');
    }
  };

  const deleteGoal = async () => {
    if (!goal?.can_edit_target) return;
    const ok = await s.deleteGoal(goal.id);
    if (ok) { s.say('Goal deleted'); onClose(); }
  };

  if (!goal) {
    return (
      <div className="vt-peek-bg" onClick={onClose}>
        <aside className="vt-peek" role="dialog" aria-label="Goal details" onClick={(e) => e.stopPropagation()}>
          <header className="vt-peek-h">
            <span className="vt-crumb-root">Loading goal…</span>
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </header>
        </aside>
      </div>
    );
  }

  const pct = goalPct(goal);
  const st = GOAL_STATUS_MAP[goal.status] || GOAL_STATUS_MAP.on_track;
  const cad = CADENCE_MAP[goal.cadence] || CADENCE_MAP.monthly;
  const ms = Array.isArray(goal.milestones) ? goal.milestones : [];
  const lockedForMe = goal.kind === 'assigned' && !goal.can_edit_target;

  return (
    <div className="vt-peek-bg" onClick={onClose}>
      <aside className="vt-peek vgl-peek" role="dialog" aria-label={goal.title} data-cm-type="goal" data-cm-target={goal.id} data-cm-label={goal.title} onClick={(e) => e.stopPropagation()}>
        <header className="vt-peek-h">
          <div className="vt-peek-crumb">
            <span className="vt-crumb-root">
              {goal.kind === 'company' ? `Vernacular ${goal.cycle}` : goal.kind === 'personal' ? 'Private Personal Goal' : `Assigned Goal · ${goal.cycle}`}
            </span>
          </div>
          <div className="vt-peek-acts">
            <button type="button" className="vt-ctl" onClick={() => setCommentsOpen(true)}>
              <Icon n="chat-teardrop-text" />
              <span>Comments{openComments > 0 ? ` · ${openComments}` : ''}</span>
            </button>
            {goal.can_edit_target && !editing && (
              <button type="button" className="vt-ctl" onClick={startEdit}>
                <Icon n="pencil-simple" /><span>Edit target</span>
              </button>
            )}
            {goal.can_edit_target && (
              <HoldButton label="Delete" holdingLabel="Hold…" className="btn vsp-del-btn" onConfirm={deleteGoal} />
            )}
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
        </header>

        <div className="vt-peek-body vgl-peek-body">
          {/* Privacy / Locked Target Notice */}
          {goal.kind === 'personal' && (
            <div className="vgl-banner is-priv">
              <Icon n="lock-simple" />
              <span>Strictly private — only you can view or edit this personal goal.</span>
            </div>
          )}
          {lockedForMe && (
            <div className="vgl-banner is-locked">
              <Icon n="lock-simple" />
              <span>Target set by <strong>{s.person(goal.assigned_by).name}</strong>. You can update progress, tick milestones &amp; post check-ins while title, target &amp; due date stay locked.</span>
            </div>
          )}

          {/* Target Edit Form (Only for CEO/Admin/Assigner or Personal Owner) */}
          {editing && form ? (
            <form className="vgl-edit-box" onSubmit={saveEdit}>
              <input className="vt-modal-title sm" maxLength={200} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required />
              <textarea className="vt-notes" rows={3} maxLength={6000} placeholder="Success criteria & context…" value={form.desc} onChange={(e) => setForm((f) => ({ ...f, desc: e.target.value }))} />
              <div className="vgl-form-grid">
                {goal.kind === 'assigned' && (
                  <div className="vgl-field">
                    <span className="sl">Assigned to</span>
                    <SingleTeammatePopover value={form.owner} onChange={(v) => setForm((f) => ({ ...f, owner: v }))} />
                  </div>
                )}
                {goal.kind !== 'company' && companyGoals.length > 0 && (
                  <div className="vgl-field">
                    <span className="sl">Aligned 2027 goal</span>
                    <OptionPopover
                      value={form.parent}
                      options={[{ id: '', label: 'Standalone goal' }, ...companyGoals.map((cg) => ({ id: cg.id, label: cg.title }))]}
                      onChange={(v) => setForm((f) => ({ ...f, parent: v }))}
                    />
                  </div>
                )}
                <div className="vgl-field">
                  <span className="sl">Target date</span>
                  <GoalDatePopover value={form.due} onChange={(v) => setForm((f) => ({ ...f, due: v }))} />
                </div>
                <div className="vgl-field">
                  <span className="sl">Check-in cadence</span>
                  <OptionPopover value={form.cadence} options={GOAL_CADENCES} onChange={(v) => setForm((f) => ({ ...f, cadence: v }))} />
                </div>
                {form.metric_type !== 'percent' && form.metric_type !== 'milestone' && (
                  <>
                    <div className="vgl-field">
                      <span className="sl">Target number</span>
                      <input className="inp num" type="number" step="any" value={form.target} onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))} />
                    </div>
                    <div className="vgl-field">
                      <span className="sl">Unit</span>
                      <input className="inp" maxLength={24} value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} />
                    </div>
                  </>
                )}
              </div>
              <div className="vt-flow-acts">
                <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>
                <button type="submit" className="btn dark" disabled={busy}>{busy ? 'Saving…' : 'Save target'}</button>
              </div>
            </form>
          ) : (
            <>
              <div className="vgl-peek-head">
                <h2>{goal.title}</h2>
                {goal.desc && (
                  <HighlightCommentLayer type="goal" target={goal.id} anchorPrefix="goal_desc" className="vgl-peek-desc-wrap">
                    <p className="vgl-peek-desc">
                      <HighlightedText
                        text={goal.desc}
                        threads={groupThreads(s.getInlineComments('goal', goal.id))}
                        onSelect={() => setCommentsOpen(true)}
                      />
                    </p>
                  </HighlightCommentLayer>
                )}
              </div>

              {/* Live Progress & Status Card */}
              <section className="vgl-prog-panel">
                <div className="vgl-prog-panel-top">
                  <div>
                    <span className="sl">Progress</span>
                    <div className="vgl-big-num num">
                      <strong>{pct}%</strong>
                      <span>{formatGoalMetric(goal)}</span>
                    </div>
                  </div>
                  <div className="vgl-status-pick">
                    {goal.can_update_progress ? (
                      <OptionPopover
                        value={goal.status}
                        options={GOAL_STATUSES}
                        onChange={updateStatus}
                        align="end"
                      />
                    ) : (
                      <GoalStatusPill status={goal.status} />
                    )}
                  </div>
                </div>

                <div className="vgl-bar is-lg">
                  <div className="vgl-bar-fill" style={{ width: `${pct}%`, background: st.color }} />
                </div>

                {goal.can_update_progress && goal.metric_type !== 'milestone' && (
                  <div className="vgl-quick-upd">
                    {goal.metric_type === 'percent' && (
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Number(quickVal || 0)}
                        aria-label="Progress percentage"
                        className="vgl-slider"
                        onChange={(e) => setQuickVal(e.target.value)}
                        onMouseUp={saveProgressNumber}
                        onTouchEnd={saveProgressNumber}
                      />
                    )}
                    <div className="vgl-quick-inp-row">
                      <label className="vgl-quick-lab">
                        <span>Current {goal.unit || 'value'}</span>
                        <input
                          type="number"
                          step="any"
                          className="inp num vgl-num-inp"
                          value={quickVal}
                          onChange={(e) => setQuickVal(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveProgressNumber(); } }}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn"
                        disabled={Number(quickVal) === Number(goal.current)}
                        onClick={saveProgressNumber}
                      >
                        Update progress
                      </button>
                      <button type="button" className="btn orange" onClick={() => setChkOpen((v) => !v)}>
                        <span>{chkOpen ? 'Hide check-in' : 'Post check-in'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {goal.can_update_progress && goal.metric_type === 'milestone' && (
                  <div className="vgl-quick-inp-row">
                    <span className="vgl-ms-auto-note">Progress updates automatically as you tick milestones below.</span>
                    <button type="button" className="btn orange" onClick={() => setChkOpen((v) => !v)}>
                      <span>{chkOpen ? 'Hide check-in' : 'Post check-in'}</span>
                    </button>
                  </div>
                )}
              </section>

              {/* Metadata Grid */}
              <dl className="vgl-meta-dl">
                <div>
                  <dt>{goal.kind === 'company' ? 'Sponsor' : 'Owner'}</dt>
                  <dd><Av p={s.person(goal.owner)} size={20} status={false} /><span>{s.person(goal.owner).name}</span></dd>
                </div>
                {goal.kind === 'assigned' && goal.assigned_by && (
                  <div>
                    <dt>Assigned by</dt>
                    <dd><Av p={s.person(goal.assigned_by)} size={20} status={false} /><span>{s.person(goal.assigned_by).name}</span></dd>
                  </div>
                )}
                <div>
                  <dt>Target date</dt>
                  <dd className="num">{goal.due ? new Date(`${goal.due}T12:00:00+01:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Open'}</dd>
                </div>
                <div>
                  <dt>Check-in cadence</dt>
                  <dd>
                    <span>{cad.label}</span>
                    {goal.next_checkin && goal.cadence !== 'none' && (
                      <small className={cx('num', isCheckinDue(goal) && 'late')}>
                        {isCheckinDue(goal) ? ' · Due now' : ` · Next ${shortDate(goal.next_checkin)}`}
                      </small>
                    )}
                  </dd>
                </div>
                {parentGoal && (
                  <div className="vgl-meta-wide">
                    <dt>Aligned to Vernacular {parentGoal.cycle}</dt>
                    <dd>
                      <button type="button" className="vgl-parent-link" onClick={() => onOpenGoal(parentGoal.id)}>
                        <Icon n="target" />
                        <span className="trunc">{parentGoal.title}</span>
                        <em className="num">{goalPct(parentGoal)}%</em>
                      </button>
                    </dd>
                  </div>
                )}
              </dl>
            </>
          )}

          {/* Check-in Composer (when opened or triggered) */}
          {chkOpen && goal.can_update_progress && (
            <section ref={chkRef} className="vgl-chk-box">
              <div className="vgl-chk-h">
                <strong>Log a check-in</strong>
                <small>Updates progress, records a snapshot, and resets the {cad.label.toLowerCase()} timer.</small>
              </div>
              <div className="vgl-chk-controls">
                <div className="vgl-seg-pills">
                  {GOAL_STATUSES.filter((x) => x.id !== 'not_started').map((stOpt) => (
                    <button
                      key={stOpt.id}
                      type="button"
                      className={cx('vt-tag-tog', chkStatus === stOpt.id && 'on')}
                      onClick={() => setChkStatus(stOpt.id)}
                    >
                      <i className="vgl-opt-dot" style={{ background: stOpt.color }} aria-hidden="true" />
                      <span>{stOpt.label}</span>
                    </button>
                  ))}
                </div>
                {goal.metric_type !== 'milestone' && (
                  <label className="vgl-chk-val">
                    <span>New {goal.unit || 'value'}</span>
                    <input
                      type="number"
                      step="any"
                      className="inp num vgl-num-inp"
                      value={chkVal}
                      onChange={(e) => setChkVal(e.target.value)}
                    />
                  </label>
                )}
              </div>
              <MentionInput
                value={chkNote}
                onChange={setChkNote}
                onSubmit={postCheckin}
                placeholder="What moved forward? Any wins, blockers, or support needed? Type @ to tag…"
                submitLabel={busy ? 'Logging…' : 'Post check-in'}
                busy={busy}
                autoFocus={focusCheckin}
              />
            </section>
          )}

          {/* Milestones Section */}
          <section className="vgl-peek-sec">
            <header className="vgl-peek-sec-h">
              <h4>Milestones <em className="num">{ms.filter((m) => m.done).length}/{ms.length}</em></h4>
              {lockedForMe && <small>Tick off completed milestones</small>}
            </header>
            {ms.length > 0 ? (
              <div className="vgl-ms-list">
                {ms.map((m) => (
                  <div key={m.id} className={cx('vgl-ms-row', m.done && 'is-done')}>
                    <button
                      type="button"
                      className={cx('vgl-ms-chk', m.done && 'on')}
                      aria-label={m.done ? `Uncheck ${m.title}` : `Complete ${m.title}`}
                      disabled={!goal.can_update_progress}
                      onClick={() => toggleMilestone(m.id)}
                    >
                      {m.done && <Icon n="check" />}
                    </button>
                    <span className="vgl-ms-t">{m.title}</span>
                    <InlineCommentPopover
                      type="goal"
                      target={goal.id}
                      anchor={`ms_${m.id}`}
                      kind="checklist"
                      quote={m.title}
                      label={m.title}
                    />
                    {goal.can_edit_target && (
                      <button type="button" className="vt-ic-btn vgl-ms-del" aria-label={`Remove ${m.title}`} onClick={() => removeMilestone(m.id)}>
                        <Icon n="x" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="vgl-quiet">
                {goal.can_edit_target ? 'Break this goal into concrete milestones below.' : 'No milestones listed for this goal.'}
              </p>
            )}
            {goal.can_edit_target && (
              <form className="vgl-ms-add-row" onSubmit={addMilestone}>
                <input
                  className="inp"
                  maxLength={160}
                  placeholder="Add a milestone…"
                  value={msAdd}
                  onChange={(e) => setMsAdd(e.target.value)}
                />
                <button type="submit" className="btn" disabled={!msAdd.trim() || busy}>Add</button>
              </form>
            )}
          </section>

          {/* Aligned Team Goals (on Vernacular 2027 Company Goals) */}
          {goal.kind === 'company' && (
            <section className="vgl-peek-sec">
              <header className="vgl-peek-sec-h">
                <h4>Aligned Team Goals <em className="num">{aligned.length}</em></h4>
                <small>{s.admin ? 'All linked company goals' : 'Your linked goals'}</small>
              </header>
              {aligned.length > 0 ? (
                <div className="vgl-aligned-list">
                  {aligned.map((ag) => (
                    <button key={ag.id} type="button" className="vgl-aligned-row" onClick={() => onOpenGoal(ag.id)}>
                      <Av p={s.person(ag.owner)} size={22} status={false} />
                      <div className="vgl-aligned-info">
                        <strong className="trunc">{ag.title}</strong>
                        <small>{s.person(ag.owner).name} · {formatGoalMetric(ag)}</small>
                      </div>
                      <span className="num vgl-aligned-pct">{goalPct(ag)}%</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="vgl-quiet">No team goals are linked to this objective yet.</p>
              )}
            </section>
          )}

          {/* Check-in History Timeline */}
          <section className="vgl-peek-sec">
            <header className="vgl-peek-sec-h">
              <h4>Check-in History <em className="num">{checkins.length}</em></h4>
              {goal.can_update_progress && !chkOpen && (
                <button type="button" className="vt-ctl pick" onClick={() => setChkOpen(true)}>
                  <Icon n="plus" /><span>Log check-in</span>
                </button>
              )}
            </header>
            {checkins.length > 0 ? (
              <div className="vgl-timeline">
                {checkins.map((c) => (
                  <article key={c.id} className="vgl-tl-item">
                    <Av p={s.person(c.u)} size={26} status={false} />
                    <div className="vgl-tl-body">
                      <div className="vgl-tl-head">
                        <strong>{s.person(c.u).name}</strong>
                        <GoalStatusPill status={c.status} />
                        {Number(c.prev) !== Number(c.val) && (
                          <span className="vgl-delta num">
                            {formatValueOnly(goal, c.prev)} → {formatValueOnly(goal, c.val)}
                          </span>
                        )}
                        <small>{dayName(c.at)}</small>
                        {(c.u === s.me || goal.can_edit_target) && (
                          <button type="button" className="vt-com-del" aria-label="Delete check-in" onClick={() => s.deleteGoalCheckin(goal.id, c.id)}>
                            <Icon n="x" />
                          </button>
                        )}
                      </div>
                      {c.note && <div className="vgl-tl-note"><Rich x={c.note} /></div>}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="vgl-quiet">No check-ins yet. Log your first progress update to start the timeline.</p>
            )}
          </section>
        </div>
      </aside>

      {commentsOpen && (
        <InlineCommentsDrawer
          type="goal"
          target={goal.id}
          title={`Comments · ${goal.title}`}
          onClose={() => setCommentsOpen(false)}
        />
      )}
    </div>
  );
}
