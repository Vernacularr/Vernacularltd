// Origin-aware @base-ui/react inline cell editors and view-bar popovers for Tasks & Office.
// Zero raw <select> or exposed mm/dd/yyyy inputs — Airtable/Notion/Linear precision under Vernacular DESIGN.md.
import { useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Faces, Icon, addDays, cx, iso, useStore } from './kit.jsx';

export const STATUSES = [
  { id: 'not_started', label: 'Not started', color: '#8C887F', hollow: true, group: 'To do' },
  { id: 'up_next', label: 'Up next', color: '#925CF8', group: 'To do' },
  { id: 'in_progress', label: 'In progress', color: '#025BE0', group: 'Active' },
  { id: 'in_review', label: 'In review', color: '#F75115', group: 'Active' },
  { id: 'on_hold', label: 'On hold', color: '#FDC319', group: 'Active' },
  { id: 'done', label: 'Done', color: '#07A11C', group: 'Complete' },
];
export const STATUS_MAP = Object.fromEntries(STATUSES.map((x) => [x.id, x]));

export const PRIORITIES = [
  { id: 'high', label: 'High', color: '#F75115', bars: 3 },
  { id: 'medium', label: 'Medium', color: '#B8860B', bars: 2 },
  { id: 'low', label: 'Low', color: '#8C887F', bars: 1 },
];
export const PRI_MAP = Object.fromEntries(PRIORITIES.map((x) => [x.id, x]));

export const EXT_REASONS = ['Client delay', 'Scope change', 'Dependency', 'Owner delay'];
export const DESK_TAGS = [['hr', 'HR'], ['legal', 'Legal'], ['attend', 'Attend']];

export const REMIND_NO_TIME = [
  { id: 'none', label: 'None' },
  { id: 'on_day', label: 'On day of event (9:00 am)' },
  { id: '1d', label: '1 day before (9:00 am)' },
  { id: '2d', label: '2 days before (9:00 am)' },
  { id: '1w', label: '1 week before (9:00 am)' },
];

export const REMIND_WITH_TIME = [
  { id: 'none', label: 'None' },
  { id: 'at_time', label: 'At time of event' },
  { id: '5m', label: '5 minutes before' },
  { id: '10m', label: '10 minutes before' },
  { id: '15m', label: '15 minutes before' },
  { id: '30m', label: '30 minutes before' },
  { id: '1h', label: '1 hour before' },
  { id: '2h', label: '2 hours before' },
  { id: '1d', label: '1 day before (9:00 am)' },
  { id: '2d', label: '2 days before (9:00 am)' },
];

const ALL_REMIND_MAP = Object.fromEntries([...REMIND_NO_TIME, ...REMIND_WITH_TIME].map((x) => [x.id, x.label]));
export const remindLabel = (id) => ALL_REMIND_MAP[id] || 'None';

export function formatTime12(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? 'pm' : 'am';
  const hr = h % 12 || 12;
  return `${hr}:${String(m).padStart(2, '0')} ${ap}`;
}

export function shortDate(ymd) {
  if (!ymd) return '';
  const today = iso();
  if (ymd === today) return 'Today';
  if (ymd === addDays(today, 1)) return 'Tomorrow';
  if (ymd === addDays(today, -1)) return 'Yesterday';
  return new Date(`${ymd}T12:00:00+01:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function formatDue(ymd, hhmm) {
  if (!ymd) return '';
  const d = shortDate(ymd);
  return hhmm ? `${d}, ${formatTime12(hhmm)}` : d;
}

// Computes exact UTC ISO timestamp for a Lagos (GMT+1) date + optional time + Notion reminder offset
export function computeLagosRemindIso(ymd, hhmm, remindId) {
  if (!ymd || !remindId || remindId === 'none') return null;
  const lagos = (dStr, tStr) => new Date(`${dStr}T${tStr}:00+01:00`);
  if (remindId === 'on_day') return lagos(ymd, '09:00').toISOString();
  if (remindId === '1d') return lagos(addDays(ymd, -1), '09:00').toISOString();
  if (remindId === '2d') return lagos(addDays(ymd, -2), '09:00').toISOString();
  if (remindId === '1w') return lagos(addDays(ymd, -7), '09:00').toISOString();
  const base = lagos(ymd, hhmm && /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : '09:00').getTime();
  const mins = { at_time: 0, '5m': 5, '10m': 10, '15m': 15, '30m': 30, '1h': 60, '2h': 120 }[remindId];
  return mins === undefined ? null : new Date(base - mins * 60e3).toISOString();
}

export function buildCalendarMonth(year, monthIdx) {
  const first = new Date(Date.UTC(year, monthIdx, 1));
  const startDow = (first.getUTCDay() + 6) % 7; // Monday = 0
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(Date.UTC(year, monthIdx, 1 - startDow + i));
    const ymd = d.toISOString().slice(0, 10);
    cells.push({ ymd, day: d.getUTCDate(), cur: d.getUTCMonth() === monthIdx });
  }
  const label = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { cells, label };
}

const TIME_SLOTS = [];
for (let h = 7; h <= 22; h++) {
  for (const m of [0, 30]) {
    TIME_SLOTS.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
}
const TIME_PRESETS = ['09:00', '12:00', '15:00', '17:00'];

function nextMonday(todayYmd) {
  const d = new Date(`${todayYmd}T12:00:00Z`);
  const dow = d.getUTCDay(); // 0 Sun..6 Sat
  const delta = ((8 - dow) % 7) || 7;
  return addDays(todayYmd, delta);
}

function longDateSummary(ymd) {
  if (!ymd) return 'Pick a date';
  return new Date(`${ymd}T12:00:00+01:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function StatusMark({ status, size = 8 }) {
  const st = STATUS_MAP[status] || STATUSES[0];
  return (
    <span
      className={cx('vt-sq', st.hollow && 'hollow')}
      aria-hidden="true"
      style={{ '--sqc': st.color, width: size, height: size }}
    />
  );
}

export function PriorityBars({ priority }) {
  const pr = PRI_MAP[priority] || PRIORITIES[1];
  return (
    <span className="vt-bars" aria-hidden="true" style={{ '--pc': pr.color }}>
      <i className={cx(pr.bars >= 1 && 'on')} style={{ height: 5 }} />
      <i className={cx(pr.bars >= 2 && 'on')} style={{ height: 8 }} />
      <i className={cx(pr.bars >= 3 && 'on')} style={{ height: 11 }} />
    </span>
  );
}

// ── Inline Status Cell Popover ──
export function StatusPopover({ value, onChange, align = 'start', compact = false }) {
  const [open, setOpen] = useState(false);
  const st = STATUS_MAP[value] || STATUSES[0];
  const groups = ['To do', 'Active', 'Complete'];

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={cx('vt-cell-btn', compact && 'compact')}
        aria-label={`Status: ${st.label}`}
        onClick={(e) => e.stopPropagation()}
      >
        <StatusMark status={st.id} />
        <span className="trunc">{st.label}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card" onClick={(e) => e.stopPropagation()}>
            {groups.map((grp, gi) => (
              <div key={grp} className="vt-pop-sec">
                {gi > 0 && <div className="vt-pop-div" />}
                <div className="vt-pop-head">{grp}</div>
                {STATUSES.filter((x) => x.group === grp).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={cx('vt-pop-item', opt.id === value && 'selected')}
                    onClick={() => { onChange(opt.id); setOpen(false); }}
                  >
                    <StatusMark status={opt.id} />
                    <span>{opt.label}</span>
                    {opt.id === value && <Icon n="check" className="vt-pop-ck" />}
                  </button>
                ))}
              </div>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Inline Priority Cell Popover ──
export function PriorityPopover({ value, onChange, align = 'start' }) {
  const [open, setOpen] = useState(false);
  const pr = PRI_MAP[value] || PRIORITIES[1];

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className="vt-cell-btn"
        aria-label={`Priority: ${pr.label}`}
        onClick={(e) => e.stopPropagation()}
      >
        <PriorityBars priority={pr.id} />
        <span>{pr.label}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Priority</div>
            {PRIORITIES.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={cx('vt-pop-item', opt.id === value && 'selected')}
                onClick={() => { onChange(opt.id); setOpen(false); }}
              >
                <PriorityBars priority={opt.id} />
                <span>{opt.label}</span>
                {opt.id === value && <Icon n="check" className="vt-pop-ck" />}
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Bespoke Vernacular Date, Custom Time & Remind Panel (ZERO native browser <input type="time"> chrome) ──
export function DateRemindPanel({
  initialDate,
  initialTime = '',
  initialRemind = 'none',
  requireRemind = false,
  submitLabel = 'Save',
  onSubmit,
  onClear,
  onCancel,
}) {
  const today = iso();
  const baseDate = initialDate || today;
  const [date, setDate] = useState(baseDate);
  const [incTime, setIncTime] = useState(!!initialTime);
  const [time, setTime] = useState(initialTime || '09:00');
  const [remind, setRemind] = useState(initialRemind || (requireRemind ? 'on_day' : 'none'));
  const [subView, setSubView] = useState('cal'); // 'cal' | 'time' | 'rem'
  const initParts = baseDate.split('-').map(Number);
  const [viewYm, setViewYm] = useState([initParts[0], initParts[1] - 1]);

  const { cells, label } = buildCalendarMonth(viewYm[0], viewYm[1]);
  const remOpts = (incTime ? REMIND_WITH_TIME : REMIND_NO_TIME).filter((x) => !requireRemind || x.id !== 'none');
  const mon = nextMonday(today);

  const shiftMonth = (delta) => {
    setViewYm(([y, m]) => {
      const d = new Date(Date.UTC(y, m + delta, 1));
      return [d.getUTCFullYear(), d.getUTCMonth()];
    });
  };
  const jumpTo = (ymd) => {
    setDate(ymd);
    const [y, m] = ymd.split('-').map(Number);
    setViewYm([y, m - 1]);
  };
  const toggleTime = () => {
    const next = !incTime;
    setIncTime(next);
    if (next) {
      if (!time) setTime('09:00');
      if (remind === 'on_day' || remind === '1w') setRemind('at_time');
      else if (requireRemind && remind === 'none') setRemind('at_time');
    } else {
      if (['at_time', '5m', '10m', '15m', '30m', '1h', '2h'].includes(remind)) setRemind('on_day');
      if (subView === 'time') setSubView('cal');
    }
  };

  const [hh, mm] = (time || '09:00').split(':').map(Number);
  const setHourMin = (nextH, nextM) => {
    const h = ((nextH % 24) + 24) % 24;
    const m = ((nextM % 60) + 60) % 60;
    setTime(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  };

  const remindPreview = (() => {
    const isoTs = computeLagosRemindIso(date, incTime ? time : null, remind);
    if (!isoTs) return '';
    return new Date(isoTs).toLocaleString('en-GB', {
      day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos',
    });
  })();

  if (subView === 'time') {
    const hr12 = hh % 12 || 12;
    const isPm = hh >= 12;
    return (
      <div className="vt-cal-rem">
        <div className="vt-cal-rem-h">
          <button type="button" className="vt-cal-nav" aria-label="Back to calendar" onClick={() => setSubView('cal')}><Icon n="caret-left" /></button>
          <span>Pick time</span>
          <span className="vt-cal-tz-tag">WAT · GMT+1</span>
        </div>

        {/* Clean Stepper (Hour : Min AM/PM) */}
        <div className="vt-time-step">
          <div className="vt-time-col">
            <button type="button" aria-label="Next hour" onClick={() => setHourMin(hh + 1, mm)}>+</button>
            <strong className="num">{String(hr12).padStart(2, '0')}</strong>
            <button type="button" aria-label="Previous hour" onClick={() => setHourMin(hh - 1, mm)}>−</button>
          </div>
          <span className="vt-time-colon">:</span>
          <div className="vt-time-col">
            <button type="button" aria-label="Add 5 minutes" onClick={() => setHourMin(hh, mm + 5)}>+</button>
            <strong className="num">{String(mm).padStart(2, '0')}</strong>
            <button type="button" aria-label="Subtract 5 minutes" onClick={() => setHourMin(hh, mm - 5)}>−</button>
          </div>
          <div className="vt-time-ap">
            <button type="button" className={cx(!isPm && 'on')} onClick={() => isPm && setHourMin(hh - 12, mm)}>AM</button>
            <button type="button" className={cx(isPm && 'on')} onClick={() => !isPm && setHourMin(hh + 12, mm)}>PM</button>
          </div>
        </div>

        {/* Quick 1-click studio slots */}
        <div className="vt-time-slots">
          {TIME_SLOTS.map((slot) => (
            <button
              key={slot}
              type="button"
              className={cx('vt-time-slot num', time === slot && 'on')}
              onClick={() => { setTime(slot); setSubView('cal'); }}
            >
              {formatTime12(slot)}
            </button>
          ))}
        </div>

        <div className="vt-cal-foot">
          <button type="button" className="vt-cal-clr" onClick={() => setSubView('cal')}>Back</button>
          <button type="button" className="btn dark" onClick={() => setSubView('cal')}>Done</button>
        </div>
      </div>
    );
  }

  if (subView === 'rem') {
    return (
      <div className="vt-cal-rem">
        <div className="vt-cal-rem-h">
          <button type="button" className="vt-cal-nav" aria-label="Back to calendar" onClick={() => setSubView('cal')}><Icon n="caret-left" /></button>
          <span>Remind me</span>
          <span className="vt-cal-tz-tag">WAT</span>
        </div>
        <div className="vt-pop-scroll" style={{ maxHeight: 220 }}>
          {remOpts.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={cx('vt-pop-item', remind === opt.id && 'selected')}
              onClick={() => { setRemind(opt.id); setSubView('cal'); }}
            >
              <span>{opt.label}</span>
              {remind === opt.id && <Icon n="check" className="vt-pop-ck" />}
            </button>
          ))}
        </div>
        <p className="vt-cal-tz">
          {remindPreview ? `Alerts you on ${remindPreview} (Workspace + email)` : 'Alerts on Workspace & email (Lagos GMT+1)'}
        </p>
      </div>
    );
  }

  return (
    <div className="vt-cal">
      {/* Selected Date & Time Readout Header */}
      <div className="vt-cal-summary">
        <span className="vt-cal-sum-date num">{longDateSummary(date)}</span>
        {incTime && (
          <button type="button" className="vt-cal-sum-time num" onClick={() => setSubView('time')}>
            {formatTime12(time)}
          </button>
        )}
      </div>

      {/* Quick 1-click chips */}
      <div className="vt-cal-quick">
        <button type="button" className={cx(date === today && 'on')} onClick={() => jumpTo(today)}>Today</button>
        <button type="button" className={cx(date === addDays(today, 1) && 'on')} onClick={() => jumpTo(addDays(today, 1))}>Tomorrow</button>
        <button type="button" className={cx(date === mon && 'on')} onClick={() => jumpTo(mon)}>Next Mon</button>
        <button type="button" className={cx(date === addDays(today, 7) && 'on')} onClick={() => jumpTo(addDays(today, 7))}>+1w</button>
      </div>

      {/* Month header */}
      <div className="vt-cal-h">
        <strong className="num">{label}</strong>
        <div className="vt-cal-navs">
          <button type="button" className="vt-cal-nav" aria-label="Previous month" onClick={() => shiftMonth(-1)}><Icon n="caret-left" /></button>
          <button type="button" className="vt-cal-nav" aria-label="Next month" onClick={() => shiftMonth(1)}><Icon n="caret-right" /></button>
        </div>
      </div>

      {/* 7-column Monday-first calendar grid */}
      <div className="vt-cal-dow" aria-hidden="true">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="vt-cal-grid num">
        {cells.map((c) => (
          <button
            key={c.ymd}
            type="button"
            className={cx('vt-cal-d', !c.cur && 'out', c.ymd === today && 'now', c.ymd === date && 'sel')}
            onClick={() => jumpTo(c.ymd)}
          >
            {c.day}
          </button>
        ))}
      </div>

      <div className="vt-pop-div" />

      {/* Include time toggle + clean custom Vernacular time presets */}
      <div className="vt-cal-opt">
        <span>Include time</span>
        <button type="button" role="switch" aria-checked={incTime} aria-label="Include time" className={cx('vt-sw sm', incTime && 'on')} onClick={toggleTime}>
          <i aria-hidden="true" />
        </button>
      </div>
      {incTime && (
        <div className="vt-cal-time-box">
          <div className="vt-cal-time-presets">
            {TIME_PRESETS.map((p) => (
              <button key={p} type="button" className={cx('num', time === p && 'on')} onClick={() => setTime(p)}>
                {formatTime12(p)}
              </button>
            ))}
          </div>
          <button type="button" className="vt-cal-time-pick" onClick={() => setSubView('time')}>
            <span className="num">{formatTime12(time)}</span>
            <small>WAT · Change</small>
            <Icon n="caret-right" />
          </button>
        </div>
      )}

      {/* Remind selector row */}
      <button type="button" className="vt-cal-opt click" onClick={() => setSubView('rem')}>
        <span className="vt-cal-opt-l"><Icon n="bell" />Remind</span>
        <span className={cx('vt-cal-opt-v', remind !== 'none' && 'on')}>
          <span className="trunc">{remindLabel(remind)}</span>
          <Icon n="caret-right" />
        </span>
      </button>
      {remindPreview && <div className="vt-cal-rem-preview">Fires {remindPreview} WAT</div>}

      <div className="vt-pop-div" />

      {/* Footer actions */}
      <div className="vt-cal-foot">
        {onClear && initialDate ? (
          <button type="button" className="vt-cal-clr" onClick={onClear}>Clear</button>
        ) : onCancel ? (
          <button type="button" className="vt-cal-clr" onClick={onCancel}>Cancel</button>
        ) : <span />}
        <button
          type="button"
          className="btn dark"
          onClick={() => onSubmit({ due: date, due_time: incTime ? (time || '09:00') : null, remind })}
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}

// ── Inline Due Date, Time & Remind Popover (with automatic Extension Reason step when pushing later!) ──
export function DueDatePopover({
  value,
  dueTime = null,
  remind = 'none',
  overdue,
  daysLate,
  extWhy,
  onChange,
  align = 'end',
  emptyLabel = 'Set date',
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(null); // { due, due_time, remind, reason }
  const hasRemind = !!value && remind && remind !== 'none';

  const commit = (draft) => {
    if (value && draft.due && draft.due > value) {
      setPending({ ...draft, reason: extWhy || 'Client delay' });
      return;
    }
    onChange(draft);
    setPending(null);
    setOpen(false);
  };

  const confirmExt = () => {
    if (!pending) return;
    onChange({ due: pending.due, due_time: pending.due_time, remind: pending.remind, ext_why: pending.reason });
    setPending(null);
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setPending(null); }}>
      <Popover.Trigger
        className={cx('vt-cell-btn vt-due-btn num', !value && 'empty', overdue && 'late')}
        aria-label={value ? `Due ${formatDue(value, dueTime)}${hasRemind ? `, reminder ${remindLabel(remind)}` : ''}` : emptyLabel}
        title={hasRemind ? `Reminder: ${remindLabel(remind)}` : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="trunc">{value ? formatDue(value, dueTime) : emptyLabel}</span>
        {hasRemind && <Icon n="bell" className="vt-rem-ic" />}
        {overdue && daysLate > 0 && <em>{daysLate}d</em>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-cal" onClick={(e) => e.stopPropagation()}>
            {pending ? (
              <div className="vt-pop-ext">
                <div className="vt-pop-head">Extension reason</div>
                <p className="vt-pop-note">
                  Moving <strong>{shortDate(value)}</strong> → <strong>{shortDate(pending.due)}</strong> is logged automatically.
                </p>
                <div className="vt-pop-list">
                  {EXT_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={cx('vt-pop-item', pending.reason === r && 'selected')}
                      onClick={() => setPending({ ...pending, reason: r })}
                    >
                      <span>{r}</span>
                      {pending.reason === r && <Icon n="check" className="vt-pop-ck" />}
                    </button>
                  ))}
                </div>
                <div className="vt-pop-ext-acts">
                  <button type="button" className="btn" onClick={() => setPending(null)}>Back</button>
                  <button type="button" className="btn dark" onClick={confirmExt}>Save extension</button>
                </div>
              </div>
            ) : (
              <DateRemindPanel
                initialDate={value}
                initialTime={dueTime || ''}
                initialRemind={remind || 'none'}
                onSubmit={commit}
                onClear={() => { onChange({ due: null, due_time: null, remind: 'none' }); setOpen(false); }}
              />
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Inline Multi-Person Picker Popover (Responsible / Informed / Managers Assigned) ──
export function PeoplePopover({ value = [], onChange, label = 'Assign', align = 'end', emptyText = 'Unassigned', canEdit = true }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const list = s.team.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));

  const toggle = (email) => {
    onChange(value.includes(email) ? value.filter((x) => x !== email) : [...value, email]);
  };

  if (!canEdit) {
    return (
      <span className={cx('vt-stage-ro', !value.length && 'empty')}>
        {value.length > 0 ? (
          <>
            <Faces who={value.slice(0, 3).map((e) => s.person(e))} size={22} />
            {value.length === 1 && <span className="trunc">{s.first(value[0])}</span>}
            {value.length > 3 && <small className="num">+{value.length - 3}</small>}
          </>
        ) : (
          <span>—</span>
        )}
      </span>
    );
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(''); }}>
      <Popover.Trigger
        className={cx('vt-cell-btn vt-ppl-btn', !value.length && 'empty')}
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
      >
        {value.length > 0 ? (
          <>
            <Faces who={value.slice(0, 3).map((e) => s.person(e))} size={22} />
            {value.length === 1 && <span className="trunc">{s.first(value[0])}</span>}
            {value.length > 3 && <small className="num">+{value.length - 3}</small>}
          </>
        ) : (
          <span>{emptyText}</span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-search">
              <Icon n="magnifying-glass" />
              <input value={q} placeholder="Find person…" aria-label="Find person" onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="vt-pop-scroll">
              {list.map((p) => {
                const on = value.includes(p.e);
                return (
                  <button key={p.e} type="button" className={cx('vt-pop-item', on && 'selected')} onClick={() => toggle(p.e)}>
                    <Av p={p} size={22} status={false} />
                    <span className="trunc">{p.name}{p.e === s.me ? ' (you)' : ''}</span>
                    {on && <Icon n="check" className="vt-pop-ck" />}
                  </button>
                );
              })}
              {!list.length && <p className="vt-pop-empty">No teammate found</p>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Inline Project / Personal Picker Popover (Ongoing projects OR Personal task) ──
export function ProjectPopover({ value, onChange, align = 'start', emptyText = 'Personal' }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const projects = Object.values(s.groups).filter((g) => g.kind === 'project' && !g.closed);
  const cur = value && s.groups[value]?.kind === 'project' ? s.groups[value] : null;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={cx('vt-cell-btn vt-proj-btn', !cur && 'is-personal')}
        aria-label={cur ? `Project: ${cur.name}` : 'Personal task'}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="vt-sq" style={{ '--sqc': cur ? '#F75115' : '#8C887F', width: 7, height: 7 }} aria-hidden="true" />
        <span className="trunc">{cur ? cur.name : emptyText}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Attach to</div>
            <button type="button" className={cx('vt-pop-item', !cur && 'selected')} onClick={() => { onChange(null); setOpen(false); }}>
              <span className="vt-sq" style={{ '--sqc': '#8C887F', width: 8, height: 8 }} />
              <span className="trunc">Personal</span>
              <small>Assigned personally</small>
              {!cur && <Icon n="check" className="vt-pop-ck" />}
            </button>
            <div className="vt-pop-div" />
            <div className="vt-pop-head">Ongoing projects</div>
            <div className="vt-pop-scroll">
              {projects.map((g) => (
                <button key={g.id} type="button" className={cx('vt-pop-item', value === g.id && 'selected')} onClick={() => { onChange(g.id); setOpen(false); }}>
                  <span className="vt-sq" style={{ '--sqc': '#F75115', width: 8, height: 8 }} />
                  <span className="trunc">{g.name}</span>
                  {g.client && <small className="trunc">{g.client}</small>}
                  {value === g.id && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
              {!projects.length && <p className="vt-pop-empty">No ongoing projects yet</p>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Sleek View-Bar Control Popover (Filter, Group By, Sort, Density, Schedule Pickers) ──
export function ViewControlPopover({ label, value, defaultValue, options, onChange, align = 'end', icon, clearable = true }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value) || options[0];
  const active = clearable && value !== defaultValue;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className="vt-ctl-wrap">
        <Popover.Trigger className={cx('vt-ctl', active && 'active', !clearable && 'pick')} aria-label={label}>
          {icon && <Icon n={icon} />}
          <span>{!clearable || active ? cur.label : label}</span>
          <Icon n="caret-down" className="vt-chv" />
        </Popover.Trigger>
        {active && (
          <button type="button" className="vt-ctl-x" aria-label={`Reset ${label}`} onClick={() => onChange(defaultValue)}>
            <Icon n="x" />
          </button>
        )}
      </div>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card">
            <div className="vt-pop-head">{label}</div>
            <div className="vt-pop-scroll">
              {options.map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  className={cx('vt-pop-item', opt.value === value && 'selected')}
                  onClick={() => { onChange(opt.value); setOpen(false); }}
                >
                  {opt.dot && <span className="vt-sq" style={{ '--sqc': opt.dot, width: 8, height: 8 }} />}
                  <span className="trunc">{opt.label}</span>
                  {opt.count != null && <small className="num">{opt.count}</small>}
                  {opt.value === value && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}


// ── Airtable / Notion Toggleable Sheet Columns Popover (Fields) ──
export const EXTRA_FIELDS = [
  { id: 'desc', label: 'Description' },
  { id: 'inf', label: 'Informed' },
  { id: 'edited', label: 'Last edited' },
  { id: 'track', label: 'Accountability' },
];

export function FieldsPopover({ value = [], onChange, align = 'end' }) {
  const [open, setOpen] = useState(false);
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl', value.length > 0 && 'pick')} aria-label="Show or hide fields">
        <Icon n="table" />
        <span>Fields{value.length > 0 ? ` · +${value.length}` : ''}</span>
        <Icon n="caret-down" className="vt-chv" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Optional columns</div>
            {EXTRA_FIELDS.map((f) => {
              const on = value.includes(f.id);
              return (
                <button key={f.id} type="button" className={cx('vt-pop-item', on && 'selected')} onClick={() => toggle(f.id)}>
                  <span>{f.label}</span>
                  <span className={cx('vt-sw sm', on && 'on')} aria-hidden="true" style={{ marginLeft: 'auto' }}><i /></span>
                </button>
              );
            })}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Shared helpers & bespoke panel for Chat & Comment Reminders (Just me vs Remind us) ──
export function formatRemindShort(isoTs) {
  if (!isoTs) return '';
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return '';
  const ymd = iso(d);
  const today = iso();
  const timeStr = d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' }).replace(/\s/g, ' ').toLowerCase();
  if (ymd === today) return `Today, ${timeStr}`;
  if (ymd === addDays(today, 1)) return `Tomorrow, ${timeStr}`;
  const dateStr = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
  return `${dateStr}, ${timeStr}`;
}

export function remindWhoLabel(recipients, s) {
  const uniq = [...new Set((recipients || []).filter(Boolean))];
  if (!uniq.length || (uniq.length === 1 && uniq[0] === s.me)) return 'Just me';
  const hasMe = uniq.includes(s.me);
  const others = uniq.filter((e) => e !== s.me).map((e) => s.first(e));
  if (hasMe) {
    if (others.length === 1) return `Me & ${others[0]}`;
    if (others.length === 2) return `Me, ${others[0]} & ${others[1]}`;
    return `Me & ${others.length} others`;
  }
  if (others.length === 1) return others[0];
  if (others.length === 2) return `${others[0]} & ${others[1]}`;
  return `${others[0]} & ${others.length - 1} others`;
}

export function remindWhoInline(recipients, s) {
  const lbl = remindWhoLabel(recipients, s);
  return lbl.replace(/^(Just|Me)\b/, (m) => m.toLowerCase());
}

export function buildQuickRemindPresets() {
  const nowMs = Date.now();
  const today = iso(nowMs);
  const lagosParts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(nowMs)).split(':').map(Number);
  const lagosMins = lagosParts[0] * 60 + lagosParts[1];
  const presets = [
    {
      id: '30m',
      title: 'In 30 minutes',
      remind_at: new Date(nowMs + 30 * 60e3).toISOString(),
    },
    {
      id: '2h',
      title: 'In 2 hours',
      remind_at: new Date(nowMs + 120 * 60e3).toISOString(),
    },
  ];
  if (lagosMins < 16 * 60 + 45) {
    presets.push({
      id: 'today5',
      title: 'Today, 5:00 pm',
      remind_at: new Date(`${today}T17:00:00+01:00`).toISOString(),
    });
  }
  const tomorrow = addDays(today, 1);
  presets.push({
    id: 'tom9',
    title: 'Tomorrow, 9:00 am',
    remind_at: new Date(`${tomorrow}T09:00:00+01:00`).toISOString(),
  });
  const mon = nextMonday(today);
  if (mon !== tomorrow) {
    presets.push({
      id: 'mon9',
      title: 'Next Monday, 9:00 am',
      remind_at: new Date(`${mon}T09:00:00+01:00`).toISOString(),
    });
  }
  return presets.map((p) => ({ ...p, sub: formatRemindShort(p.remind_at) }));
}

export function MessageRemindPanel({
  members = [],
  initialMode = 'me',
  initialRecipients = null,
  initialView = 'quick',
  showNote = true,
  submitLabel = 'Set reminder',
  onSubmit,
  onCancel,
}) {
  const s = useStore();
  const others = members.filter((p) => p && p.e && p.e !== s.me && p.active !== false);
  const initExtras = Array.isArray(initialRecipients)
    ? initialRecipients.filter((e) => e !== s.me && others.some((p) => p.e === e))
    : [];
  const [mode, setMode] = useState(initExtras.length ? 'us' : initialMode); // 'me' | 'us'
  const [picked, setPicked] = useState(initExtras);
  const [view, setView] = useState(initialView); // 'quick' | 'custom'
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');

  const finalRecipients = mode === 'us' ? [s.me, ...picked] : [s.me];
  const whoText = remindWhoLabel(finalRecipients, s);
  const presets = buildQuickRemindPresets();

  const togglePerson = (email) => {
    setPicked((cur) => (cur.includes(email) ? cur.filter((x) => x !== email) : [...cur, email]));
  };
  const allOthersOn = others.length > 0 && others.every((p) => picked.includes(p.e));
  const toggleEveryone = () => {
    setPicked(allOthersOn ? [] : others.map((p) => p.e));
  };

  const shownOthers = q.trim()
    ? others.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()) || p.e.toLowerCase().includes(q.trim().toLowerCase()))
    : others;

  const commit = (remindAt, label) => {
    if (!remindAt) return;
    onSubmit({
      remind_at: remindAt,
      label: label || formatRemindShort(remindAt),
      recipients: finalRecipients,
      note: note.trim(),
      whoLabel: whoText,
    });
  };

  const handleCustomSubmit = ({ due, due_time, remind }) => {
    const eff = remind && remind !== 'none' ? remind : (due_time ? 'at_time' : 'on_day');
    const remindAt = computeLagosRemindIso(due, due_time, eff);
    if (!remindAt) return;
    commit(remindAt, formatRemindShort(remindAt));
  };

  return (
    <div className="v-mr" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      {/* Header + Just me / Remind us segmented switch */}
      <div className="v-mr-top">
        <div className="v-mr-title">
          <Icon n="bell" />
          <span>Remind</span>
        </div>
        {others.length > 0 ? (
          <div className="v-mr-seg" role="group" aria-label="Who to remind">
            <button type="button" className={cx(mode === 'me' && 'on')} onClick={() => setMode('me')}>Just me</button>
            <button type="button" className={cx(mode === 'us' && 'on')} onClick={() => setMode('us')}>Remind us</button>
          </div>
        ) : (
          <span className="v-mr-only">Just you</span>
        )}
      </div>

      {/* Teammate picker when "Remind us" is chosen */}
      {mode === 'us' && others.length > 0 && (
        <div className="v-mr-us">
          <div className="v-mr-us-h">
            <span>Add people to remind with you</span>
            {others.length > 1 && (
              <button type="button" className="v-mr-all" onClick={toggleEveryone}>
                {allOthersOn ? 'Only me' : 'Everyone'}
              </button>
            )}
          </div>
          {others.length > 5 && (
            <div className="v-mr-search">
              <Icon n="magnifying-glass" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter teammates…" aria-label="Filter teammates" />
            </div>
          )}
          <div className="v-mr-chips">
            <span className="v-mr-chip is-me" title="Always includes you">
              <Av p={s.mine} size={16} status={false} />
              <span>You</span>
            </span>
            {shownOthers.map((p) => {
              const on = picked.includes(p.e);
              return (
                <button
                  key={p.e}
                  type="button"
                  className={cx('v-mr-chip', on && 'on')}
                  aria-pressed={on}
                  onClick={() => togglePerson(p.e)}
                >
                  <Av p={p} size={16} status={false} />
                  <span className="trunc">{s.first(p.e)}</span>
                  {on && <Icon n="check" className="v-mr-ck" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {view === 'custom' ? (
        <div className="v-mr-cal">
          <DateRemindPanel
            initialDate={iso()}
            initialTime="09:00"
            initialRemind="at_time"
            requireRemind
            submitLabel={submitLabel}
            onSubmit={handleCustomSubmit}
            onCancel={() => setView('quick')}
          />
        </div>
      ) : (
        <>
          <div className="vt-pop-div" />
          <div className="vt-pop-head">When (Lagos WAT)</div>
          <div className="v-mr-list">
            {presets.map((pr) => (
              <button key={pr.id} type="button" className="vt-pop-item" onClick={() => commit(pr.remind_at, pr.sub)}>
                <span className="trunc">{pr.title}</span>
                <small className="num">{pr.sub}</small>
              </button>
            ))}
            <button type="button" className="vt-pop-item v-mr-custom-btn" onClick={() => setView('custom')}>
              <Icon n="bell" className="vt-at-ic" />
              <span>Pick date &amp; time…</span>
              <Icon n="caret-right" className="vt-pop-ck" />
            </button>
          </div>
          {showNote && (
            <>
              <div className="vt-pop-div" />
              <input
                className="v-mr-note"
                value={note}
                maxLength={200}
                placeholder="Optional note (defaults to message text)…"
                aria-label="Optional reminder note"
                onChange={(e) => setNote(e.target.value)}
              />
            </>
          )}
          <div className="v-mr-foot">
            <span className="trunc">Alerts <strong>{remindWhoInline(finalRecipients, s)}</strong> in Workspace &amp; email</span>
            {onCancel && <button type="button" className="v-mr-cancel" onClick={onCancel}>Close</button>}
          </div>
        </>
      )}
    </div>
  );
}
