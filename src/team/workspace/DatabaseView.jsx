// Notion / Airtable-grade Custom Database Engine (Inline & Full-Page):
// 9 Property types, 5 Switchable Views (Table, Board, List, Gallery, Calendar),
// Per-view Filter / Sort / Group / Properties / Search, Column Footer Calculations,
// WAI-ARIA arrow-key grid navigation, and Row-as-Page Side Peek.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Faces, Icon, addDays, cx, dayName, iso, useStore } from './kit.jsx';
import { DateRemindPanel, PeoplePopover, ProjectPopover, shortDate } from './TaskCells.jsx';
import { EmptyTasks, GlidingTabs } from './Tasks.jsx';
import AutomationsDrawer from './Automations.jsx';

export const DB_PROP_TYPES = [
  { id: 'text', label: 'Text', k: 'Aa' },
  { id: 'number', label: 'Number', k: '#' },
  { id: 'select', label: 'Select', k: '◉' },
  { id: 'multi', label: 'Multi-select', k: '☰' },
  { id: 'status', label: 'Status', k: '▪' },
  { id: 'date', label: 'Date', k: '◷' },
  { id: 'person', label: 'Person', k: '@' },
  { id: 'checkbox', label: 'Checkbox', k: '☑' },
  { id: 'url', label: 'URL / Link', k: '↗' },
  { id: 'relation', label: 'Project link', k: '⛓' },
];
const PROP_K = Object.fromEntries(DB_PROP_TYPES.map((x) => [x.id, x.k]));

export const DB_LAYOUTS = [
  { id: 'table', label: 'Table', desc: 'Flat spreadsheet grid with inline editing' },
  { id: 'board', label: 'Board', desc: 'Drag-and-drop Kanban columns' },
  { id: 'list', label: 'List', desc: 'Minimal scannable page list' },
  { id: 'gallery', label: 'Gallery', desc: 'Visual architectural card grid' },
  { id: 'calendar', label: 'Calendar', desc: 'Monthly grid plotted by a Date column' },
];

const DB_STATUSES = [
  { id: 'not_started', label: 'Not started', color: '#8C887F', hollow: true },
  { id: 'in_progress', label: 'In progress', color: '#025BE0' },
  { id: 'in_review', label: 'In review', color: '#925CF8' },
  { id: 'done', label: 'Done', color: '#07A11C' },
];
const DB_STATUS_MAP = Object.fromEntries(DB_STATUSES.map((x) => [x.id, x]));

const OPT_COLORS = [
  { c: '#F75115', fg: '#FFFFFF', bg: '#FEF1EB', ink: '#94310D' },
  { c: '#025BE0', fg: '#FFFFFF', bg: '#E6F0FD', ink: '#013786' },
  { c: '#07A11C', fg: '#FFFFFF', bg: '#E3F7E6', ink: '#046111' },
  { c: '#925CF8', fg: '#FFFFFF', bg: '#F2EBFE', ink: '#5728B8' },
  { c: '#FDC319', fg: '#171715', bg: '#FFF5D6', ink: '#654E0A' },
  { c: '#10D1EB', fg: '#171715', bg: '#E2F9FD', ink: '#085E6B' },
  { c: '#45433F', fg: '#FFFFFF', bg: '#EFECE4', ink: '#171715' },
];
const optStyle = (hex) => OPT_COLORS.find((x) => x.c === hex) || OPT_COLORS[6];

function fmtNumber(val, format) {
  if (val === '' || val === null || val === undefined || Number.isNaN(Number(val))) return '';
  const n = Number(val);
  if (format === 'ngn') return `₦${n.toLocaleString('en-NG')}`;
  if (format === 'usd') return `$${n.toLocaleString('en-US')}`;
  if (format === 'pct') return `${n}%`;
  return n.toLocaleString('en-US');
}

function urlHost(raw) {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const h = u.hostname.replace(/^www\./, '');
    if (h.includes('docs.google.com')) return 'Google Doc';
    if (h.includes('drive.google.com')) return 'Google Drive';
    if (h.includes('youtube.com') || h.includes('youtu.be')) return 'YouTube';
    if (h.includes('figma.com')) return 'Figma';
    return h;
  } catch { return raw; }
}

function safeHref(raw) {
  if (!raw) return '';
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

function useEscClose(open, close) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, close]);
}

// ── Reusable Live Database Property Cell (used in Table, Board, List, Gallery & Row Page/Peek) ──
export function DbCell({ col, value, onChange, onSchemaPatch, compact = false, align = 'start' }) {
  const s = useStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => { if (!editing) setDraft(value ?? ''); }, [value, editing]);

  if (col.type === 'checkbox') {
    const on = !!value;
    return (
      <button
        type="button"
        className={cx('vt-ck', on && 'on')}
        aria-label={`${col.name}: ${on ? 'checked' : 'unchecked'}`}
        onClick={(e) => { e.stopPropagation(); onChange(!on); }}
      >
        {on && <Icon n="check" />}
      </button>
    );
  }

  if (col.type === 'text' || col.type === 'number') {
    const commit = () => {
      setEditing(false);
      const next = col.type === 'number' ? (String(draft).trim() === '' ? '' : Number(draft)) : String(draft);
      if (col.type === 'number' && Number.isNaN(next)) { setDraft(value ?? ''); return; }
      if (next !== (value ?? '')) onChange(next);
    };
    if (editing) {
      return (
        <input
          className={cx('vdb-inp', col.type === 'number' && 'num')}
          type={col.type === 'number' ? 'number' : 'text'}
          step="any"
          autoFocus
          value={draft}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); commit(); }
            else if (e.key === 'Escape') { e.preventDefault(); setDraft(value ?? ''); setEditing(false); }
          }}
        />
      );
    }
    const shown = col.type === 'number' ? fmtNumber(value, col.format) : String(value || '');
    return (
      <button
        type="button"
        className={cx('vt-cell-btn vdb-txt-btn', col.type === 'number' && 'num', !shown && 'empty')}
        onClick={(e) => { e.stopPropagation(); setEditing(true); }}
      >
        <span className="trunc">{shown || (compact ? '—' : 'Empty')}</span>
      </button>
    );
  }

  if (col.type === 'url') {
    const raw = String(value || '').trim();
    return (
      <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setDraft(raw); }}>
        <div className="vdb-url-wrap" onClick={(e) => e.stopPropagation()}>
          {raw ? (
            <a href={safeHref(raw)} target="_blank" rel="noopener noreferrer" className="vdb-url-chip">
              <Icon n="link" />
              <span className="trunc">{urlHost(raw)}</span>
            </a>
          ) : null}
          <Popover.Trigger className={cx('vt-cell-btn vdb-url-ed', !raw && 'empty')} aria-label={`Edit ${col.name}`}>
            {raw ? <Icon n="pencil-simple" /> : <span>Add link</span>}
          </Popover.Trigger>
        </div>
        <Popover.Portal>
          <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
            <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
              <div className="vt-pop-custom">
                <span>{col.name} URL</span>
                <input
                  type="url"
                  autoFocus
                  placeholder="https://…"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); onChange(String(draft).trim()); setOpen(false); }
                    else if (e.key === 'Escape') setOpen(false);
                  }}
                />
                <div className="vt-pop-ext-acts">
                  {raw && <button type="button" className="btn" onClick={() => { onChange(''); setOpen(false); }}>Clear</button>}
                  <button type="button" className="btn dark" onClick={() => { onChange(String(draft).trim()); setOpen(false); }}>Save</button>
                </div>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    );
  }

  if (col.type === 'status') {
    const cur = DB_STATUS_MAP[value] || DB_STATUSES[0];
    return (
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className="vt-cell-btn" onClick={(e) => e.stopPropagation()}>
          <span className={cx('vt-sq', cur.hollow && 'hollow')} style={{ '--sqc': cur.color, width: 8, height: 8 }} aria-hidden="true" />
          <span className="trunc">{cur.label}</span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
            <Popover.Popup className="vt-pop-card" onClick={(e) => e.stopPropagation()}>
              <div className="vt-pop-head">{col.name}</div>
              {DB_STATUSES.map((st) => (
                <button key={st.id} type="button" className={cx('vt-pop-item', st.id === cur.id && 'selected')} onClick={() => { onChange(st.id); setOpen(false); }}>
                  <span className={cx('vt-sq', st.hollow && 'hollow')} style={{ '--sqc': st.color, width: 8, height: 8 }} />
                  <span>{st.label}</span>
                  {st.id === cur.id && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    );
  }

  if (col.type === 'select' || col.type === 'multi') {
    const isMulti = col.type === 'multi';
    const opts = Array.isArray(col.options) ? col.options : [];
    const selectedIds = isMulti ? (Array.isArray(value) ? value : []) : (value ? [value] : []);
    const selectedOpts = selectedIds.map((id) => opts.find((o) => o.id === id)).filter(Boolean);
    const ql = q.trim().toLowerCase();
    const filtered = opts.filter((o) => !ql || o.label.toLowerCase().includes(ql));
    const exactMatch = opts.some((o) => o.label.toLowerCase() === ql);

    const toggleOpt = (id) => {
      if (isMulti) {
        const next = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
        onChange(next);
      } else {
        onChange(selectedIds[0] === id ? '' : id);
        setOpen(false);
      }
    };
    const createOpt = () => {
      const label = q.trim();
      if (!label || !onSchemaPatch) return;
      const color = OPT_COLORS[opts.length % OPT_COLORS.length].c;
      const newOpt = { id: `o_${Date.now().toString(36)}`, label, color };
      onSchemaPatch(col.id, { options: [...opts, newOpt] });
      setQ('');
      if (isMulti) onChange([...selectedIds, newOpt.id]);
      else { onChange(newOpt.id); setOpen(false); }
    };
    const removeOpt = (id) => {
      if (!onSchemaPatch) return;
      onSchemaPatch(col.id, { options: opts.filter((o) => o.id !== id) });
      if (isMulti) onChange(selectedIds.filter((x) => x !== id));
      else if (value === id) onChange('');
    };

    return (
      <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(''); }}>
        <Popover.Trigger className={cx('vt-cell-btn vdb-tags-btn', !selectedOpts.length && 'empty')} onClick={(e) => e.stopPropagation()}>
          {selectedOpts.length > 0 ? (
            <span className="vdb-tags">
              {selectedOpts.slice(0, compact ? 2 : 6).map((o) => {
                const st = optStyle(o.color);
                return <span key={o.id} className="vdb-tag" style={{ background: st.bg, color: st.ink }}><i style={{ background: st.c }} />{o.label}</span>;
              })}
              {compact && selectedOpts.length > 2 && <small className="num">+{selectedOpts.length - 2}</small>}
            </span>
          ) : <span>{compact ? '—' : 'Select'}</span>}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
            <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
              <div className="vt-pop-search">
                <Icon n="magnifying-glass" />
                <input
                  value={q}
                  placeholder="Find or create option…"
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() && !exactMatch) { e.preventDefault(); createOpt(); } }}
                />
              </div>
              <div className="vt-pop-scroll">
                {filtered.map((o) => {
                  const st = optStyle(o.color);
                  const on = selectedIds.includes(o.id);
                  return (
                    <div key={o.id} className="vdb-opt-row">
                      <button type="button" className={cx('vt-pop-item', on && 'selected')} onClick={() => toggleOpt(o.id)}>
                        <span className="vdb-tag" style={{ background: st.bg, color: st.ink }}><i style={{ background: st.c }} />{o.label}</span>
                        {on && <Icon n="check" className="vt-pop-ck" />}
                      </button>
                      {onSchemaPatch && (
                        <button type="button" className="vdb-opt-del" aria-label={`Delete ${o.label}`} onClick={() => removeOpt(o.id)}>
                          <Icon n="x" />
                        </button>
                      )}
                    </div>
                  );
                })}
                {q.trim() && !exactMatch && onSchemaPatch && (
                  <button type="button" className="vt-pop-item" onClick={createOpt}>
                    <Icon n="plus" />
                    <span>Create <b>“{q.trim()}”</b></span>
                  </button>
                )}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    );
  }

  if (col.type === 'date') {
    const ymd = typeof value === 'string' ? value : '';
    return (
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className={cx('vt-cell-btn vt-due-btn num', !ymd && 'empty')} onClick={(e) => e.stopPropagation()}>
          <span>{ymd ? shortDate(ymd) : (compact ? '—' : 'Set date')}</span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
            <Popover.Popup className="vt-pop-card vt-pop-cal" onClick={(e) => e.stopPropagation()}>
              <DateRemindPanel
                initialDate={ymd || iso()}
                initialRemind="none"
                submitLabel="Set date"
                onSubmit={({ due }) => { onChange(due || ''); setOpen(false); }}
                onClear={() => { onChange(''); setOpen(false); }}
              />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    );
  }

  if (col.type === 'person') {
    const arr = Array.isArray(value) ? value : (value ? [value] : []);
    return (
      <div onClick={(e) => e.stopPropagation()}>
        <PeoplePopover value={arr} align={align} emptyText={compact ? '—' : 'Assign'} onChange={(next) => onChange(next)} />
      </div>
    );
  }

  if (col.type === 'relation') {
    return (
      <div onClick={(e) => e.stopPropagation()}>
        <ProjectPopover value={value || null} align={align} emptyText={compact ? '—' : 'Link project'} onChange={(g) => onChange(g || '')} />
      </div>
    );
  }

  return <span className="vt-muted-cell">—</span>;
}

// ── Column Header Popover (Rename, Change Type, Format, Sort, Hide, Delete) ──
function ColumnMenu({ col, onPatch, onSort, onHide, onDelete }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(col.name);
  useEffect(() => { if (open) setName(col.name); }, [open, col.name]);
  useEscClose(open, () => setOpen(false));

  const commitName = () => {
    const clean = name.trim();
    if (clean && clean !== col.name) onPatch({ name: clean });
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="vdb-th-btn">
        <span className="vdb-th-k" aria-hidden="true">{PROP_K[col.type] || 'Aa'}</span>
        <span className="trunc">{col.name}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-custom">
              <span>Property name</span>
              <input
                value={name}
                maxLength={48}
                onChange={(e) => setName(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => { if (e.key === 'Enter') { commitName(); setOpen(false); } }}
              />
            </div>
            <div className="vt-pop-div" />
            <div className="vt-pop-head">Property type</div>
            <div className="vt-pop-scroll" style={{ maxHeight: 168 }}>
              {DB_PROP_TYPES.map((t) => (
                <button key={t.id} type="button" className={cx('vt-pop-item', col.type === t.id && 'selected')} onClick={() => { onPatch({ type: t.id }); setOpen(false); }}>
                  <span className="vdb-type-k">{t.k}</span>
                  <span>{t.label}</span>
                  {col.type === t.id && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </div>
            {col.type === 'number' && (
              <>
                <div className="vt-pop-div" />
                <div className="vt-pop-head">Number format</div>
                <div className="vdb-fmt-row">
                  {[['plain', '123'], ['ngn', '₦ NGN'], ['usd', '$ USD'], ['pct', '%']].map(([id, lab]) => (
                    <button key={id} type="button" className={cx('vt-tag-tog', (col.format || 'plain') === id && 'on')} onClick={() => onPatch({ format: id })}>{lab}</button>
                  ))}
                </div>
              </>
            )}
            <div className="vt-pop-div" />
            <button type="button" className="vt-pop-item" onClick={() => { onSort('asc'); setOpen(false); }}><span>Sort A → Z</span></button>
            <button type="button" className="vt-pop-item" onClick={() => { onSort('desc'); setOpen(false); }}><span>Sort Z → A</span></button>
            <button type="button" className="vt-pop-item" onClick={() => { onHide(); setOpen(false); }}><span>Hide in this view</span></button>
            <button type="button" className="vt-pop-item danger" onClick={() => { onDelete(); setOpen(false); }}><span>Delete property</span></button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Add New Property Column Popover ──
function AddColumnPopover({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState('text');
  useEscClose(open, () => setOpen(false));

  const submit = (chosenType = type) => {
    const label = name.trim() || DB_PROP_TYPES.find((x) => x.id === chosenType)?.label || 'Field';
    onAdd({
      id: `c_${Date.now().toString(36)}`,
      name: label,
      type: chosenType,
      ...(chosenType === 'select' || chosenType === 'multi' ? { options: [] } : {}),
    });
    setName('');
    setType('text');
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="vdb-add-col" title="Add property" aria-label="Add property">
        <Icon n="plus" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-custom">
              <span>New property</span>
              <input
                autoFocus
                maxLength={48}
                placeholder="e.g. Budget, Creator, Handle…"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
              />
            </div>
            <div className="vt-pop-div" />
            <div className="vt-pop-head">Choose type</div>
            <div className="vt-pop-scroll">
              {DB_PROP_TYPES.map((t) => (
                <button key={t.id} type="button" className={cx('vt-pop-item', type === t.id && 'selected')} onClick={() => submit(t.id)}>
                  <span className="vdb-type-k">{t.k}</span>
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Add View Popover ──
function AddViewPopover({ onAdd }) {
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="vdb-add-view" title="Add view" aria-label="Add view">
        <Icon n="plus" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Add view</div>
            {DB_LAYOUTS.map((l) => (
              <button key={l.id} type="button" className="vt-pop-item" onClick={() => { onAdd(l); setOpen(false); }}>
                <div className="vp-slash-t">
                  <strong>{l.label}</strong>
                  <small>{l.desc}</small>
                </div>
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Compact Custom Picker (replaces native <select> everywhere) ──
function InlinePick({ value, options, placeholder = 'Pick…', onChange, ariaLabel }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.id === value);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="vdb-f-pick" aria-label={ariaLabel}>
        <span className="trunc">{cur ? cur.label : placeholder}</span>
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-scroll" style={{ maxHeight: 200 }}>
              {options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={cx('vt-pop-item', value === o.id && 'selected')}
                  onClick={() => { onChange(o.id); setOpen(false); }}
                >
                  <span className="trunc">{o.label}</span>
                  {value === o.id && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Notion-Grade Type-Aware Filter & Multi-Level Sort Popovers ──
const NO_VAL_OPS = new Set(['empty', 'not_empty', 'checked', 'unchecked', 'today', 'before_today', 'after_today', 'next_7', 'past_7']);

function filterOpsFor(type) {
  if (type === 'checkbox') return [{ id: 'checked', label: 'is checked' }, { id: 'unchecked', label: 'is unchecked' }];
  if (type === 'status' || type === 'relation') {
    return [{ id: 'is', label: 'is' }, { id: 'is_not', label: 'is not' }, { id: 'empty', label: 'is empty' }, { id: 'not_empty', label: 'is not empty' }];
  }
  if (type === 'select' || type === 'multi') {
    return [{ id: 'contains', label: 'contains' }, { id: 'not_contains', label: 'does not contain' }, { id: 'empty', label: 'is empty' }, { id: 'not_empty', label: 'is not empty' }];
  }
  if (type === 'person') {
    return [{ id: 'contains', label: 'contains' }, { id: 'not_contains', label: 'does not contain' }, { id: 'empty', label: 'is empty' }, { id: 'not_empty', label: 'is not empty' }];
  }
  if (type === 'number') {
    return [
      { id: 'eq', label: '=' }, { id: 'neq', label: '≠' },
      { id: 'gt', label: '>' }, { id: 'gte', label: '≥' },
      { id: 'lt', label: '<' }, { id: 'lte', label: '≤' },
      { id: 'empty', label: 'is empty' }, { id: 'not_empty', label: 'is not empty' },
    ];
  }
  if (type === 'date') {
    return [
      { id: 'today', label: 'is today' },
      { id: 'before_today', label: 'is before today' },
      { id: 'after_today', label: 'is after today' },
      { id: 'next_7', label: 'within next 7 days' },
      { id: 'past_7', label: 'within past 7 days' },
      { id: 'is', label: 'is on' },
      { id: 'before', label: 'is before' },
      { id: 'after', label: 'is after' },
      { id: 'on_or_before', label: 'is on or before' },
      { id: 'on_or_after', label: 'is on or after' },
      { id: 'empty', label: 'is empty' },
      { id: 'not_empty', label: 'is not empty' },
    ];
  }
  return [
    { id: 'contains', label: 'contains' },
    { id: 'not_contains', label: 'does not contain' },
    { id: 'is', label: 'is' },
    { id: 'is_not', label: 'is not' },
    { id: 'starts_with', label: 'starts with' },
    { id: 'ends_with', label: 'ends with' },
    { id: 'empty', label: 'is empty' },
    { id: 'not_empty', label: 'is not empty' },
  ];
}

function defaultFilterOp(type) {
  if (type === 'checkbox') return 'checked';
  if (type === 'status' || type === 'relation') return 'is';
  if (type === 'number') return 'gte';
  if (type === 'date') return 'today';
  return 'contains';
}

function InlineDatePick({ value, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="vdb-f-pick num" aria-label="Pick filter date">
        <span className="trunc">{value ? shortDate(value) : 'Pick date…'}</span>
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-cal" onClick={(e) => e.stopPropagation()}>
            <DateRemindPanel
              initialDate={value || iso()}
              initialRemind="none"
              submitLabel="Use date"
              onSubmit={({ due }) => { onChange(due || ''); setOpen(false); }}
              onClear={() => { onChange(''); setOpen(false); }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function describeFilterRule(f, cols, s) {
  const col = cols.find((c) => c.id === f.col) || cols[0];
  const opLabel = filterOpsFor(col?.type).find((o) => o.id === f.op)?.label || f.op;
  if (NO_VAL_OPS.has(f.op)) return `${col?.name || 'Field'} ${opLabel}`;
  let vLabel = String(f.val ?? '').trim();
  if (!vLabel) return `${col?.name || 'Field'} ${opLabel} …`;
  if (col?.type === 'status') vLabel = DB_STATUS_MAP[vLabel]?.label || vLabel;
  else if (col?.type === 'select' || col?.type === 'multi') vLabel = (col.options || []).find((o) => o.id === vLabel)?.label || vLabel;
  else if (col?.type === 'person') vLabel = vLabel === '__me__' ? 'Me' : (s.person(vLabel)?.name || vLabel);
  else if (col?.type === 'relation') vLabel = s.groups[vLabel]?.name || vLabel;
  else if (col?.type === 'date') vLabel = shortDate(vLabel);
  return `${col?.name || 'Field'} ${opLabel} ${vLabel}`;
}

function DbFilterPopover({ schema, filters, filterMatch = 'all', onChange, onMatchChange, triggerLabel = null }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  const cols = [{ id: '_title', name: 'Name', type: 'text' }, ...schema];
  const colOpts = cols.map((c) => ({ id: c.id, label: c.name }));
  const teamOpts = [
    { id: '__me__', label: 'Me (current user)' },
    ...s.team.map((p) => ({ id: p.e, label: p.name })),
  ];
  const projOpts = Object.values(s.groups)
    .filter((g) => g.kind === 'project' && !g.closed)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((g) => ({ id: g.id, label: g.name }));

  const addRule = () => {
    const first = cols[1] || cols[0];
    onChange([...filters, { id: `f_${Date.now().toString(36)}`, col: first.id, op: defaultFilterOp(first.type), val: '' }]);
  };
  const updRule = (id, patch) => onChange(filters.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const delRule = (id) => onChange(filters.filter((f) => f.id !== id));

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl', filters.length > 0 && 'active')}>
        <span>{triggerLabel || `Filter${filters.length > 0 ? ` (${filters.length})` : ''}`}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vdb-pop-lg" onClick={(e) => e.stopPropagation()}>
            <div className="vdb-pop-hrow">
              <div className="vt-pop-head">Filter rows</div>
              {filters.length > 1 && onMatchChange && (
                <div className="va-match-tog" role="group" aria-label="Filter match logic">
                  <button type="button" className={cx(filterMatch !== 'any' && 'on')} onClick={() => onMatchChange('all')}>And</button>
                  <button type="button" className={cx(filterMatch === 'any' && 'on')} onClick={() => onMatchChange('any')}>Or</button>
                </div>
              )}
            </div>
            {filters.length === 0 && <p className="vt-pop-empty">No active filters. Add a rule to slice this view.</p>}
            {filters.map((f, idx) => {
              const col = cols.find((c) => c.id === f.col) || cols[0];
              const ops = filterOpsFor(col.type);
              const needsVal = !NO_VAL_OPS.has(f.op);
              return (
                <div key={f.id} className="vdb-f-row">
                  <span className="vdb-f-join">{idx === 0 ? 'Where' : (filterMatch === 'any' ? 'Or' : 'And')}</span>
                  <InlinePick
                    ariaLabel="Filter column"
                    value={f.col}
                    options={colOpts}
                    onChange={(nextColId) => {
                      const nextCol = cols.find((c) => c.id === nextColId);
                      updRule(f.id, { col: nextColId, op: defaultFilterOp(nextCol?.type), val: '' });
                    }}
                  />
                  <InlinePick
                    ariaLabel="Filter operator"
                    value={f.op}
                    options={ops}
                    onChange={(op) => updRule(f.id, { op })}
                  />
                  {needsVal && (
                    col.type === 'status' ? (
                      <InlinePick
                        ariaLabel="Filter status"
                        value={f.val || ''}
                        placeholder="Status…"
                        options={DB_STATUSES.map((st) => ({ id: st.id, label: st.label }))}
                        onChange={(val) => updRule(f.id, { val })}
                      />
                    ) : (col.type === 'select' || col.type === 'multi') ? (
                      <InlinePick
                        ariaLabel="Filter option"
                        value={f.val || ''}
                        placeholder="Option…"
                        options={(col.options || []).map((o) => ({ id: o.id, label: o.label }))}
                        onChange={(val) => updRule(f.id, { val })}
                      />
                    ) : col.type === 'person' ? (
                      <InlinePick
                        ariaLabel="Filter person"
                        value={f.val || ''}
                        placeholder="Person…"
                        options={teamOpts}
                        onChange={(val) => updRule(f.id, { val })}
                      />
                    ) : col.type === 'relation' ? (
                      <InlinePick
                        ariaLabel="Filter project"
                        value={f.val || ''}
                        placeholder="Project…"
                        options={projOpts}
                        onChange={(val) => updRule(f.id, { val })}
                      />
                    ) : col.type === 'date' ? (
                      <InlineDatePick value={f.val || ''} onChange={(val) => updRule(f.id, { val })} />
                    ) : (
                      <input
                        type={col.type === 'number' ? 'number' : 'text'}
                        step="any"
                        className={cx(col.type === 'number' && 'num')}
                        value={f.val ?? ''}
                        placeholder={col.type === 'number' ? '0' : 'Value…'}
                        onChange={(e) => updRule(f.id, { val: e.target.value })}
                      />
                    )
                  )}
                  <button type="button" className="vdb-opt-del" aria-label="Remove filter" onClick={() => delRule(f.id)}><Icon n="x" /></button>
                </div>
              );
            })}
            <div className="vt-pop-div" />
            <div className="vdb-pop-foot">
              <button type="button" className="vt-pop-item" onClick={addRule}><Icon n="plus" /><span>Add filter rule</span></button>
              {filters.length > 0 && <button type="button" className="vt-pop-item danger" onClick={() => onChange([])}>Clear all</button>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function DbSortPopover({ schema, sorts, onChange, triggerLabel = null }) {
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  const cols = [{ id: '_title', name: 'Name', type: 'text' }, ...schema];
  const colOpts = cols.map((c) => ({ id: c.id, label: c.name }));
  const addSort = () => {
    const used = new Set(sorts.map((x) => x.col));
    const next = cols.find((c) => !used.has(c.id)) || cols[0];
    onChange([...sorts, { col: next.id, dir: 'asc' }]);
  };
  const updSort = (idx, patch) => onChange(sorts.map((st, i) => (i === idx ? { ...st, ...patch } : st)));
  const delSort = (idx) => onChange(sorts.filter((_, i) => i !== idx));
  const moveSort = (idx, delta) => {
    const j = idx + delta;
    if (j < 0 || j >= sorts.length) return;
    const next = [...sorts];
    const [item] = next.splice(idx, 1);
    next.splice(j, 0, item);
    onChange(next);
  };
  const firstLabel = sorts[0] ? (cols.find((c) => c.id === sorts[0].col)?.name || '') : '';

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl', sorts.length > 0 && 'active')}>
        <span>{triggerLabel || (sorts.length > 1 ? `Sort (${sorts.length})` : sorts.length === 1 ? `Sort: ${firstLabel}` : 'Sort')}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vdb-pop-lg" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Sort by</div>
            {sorts.length === 0 ? (
              <div className="vt-pop-scroll" style={{ maxHeight: 240 }}>
                {cols.map((c) => (
                  <div key={c.id} className="vdb-opt-row">
                    <button type="button" className="vt-pop-item" onClick={() => onChange([{ col: c.id, dir: 'asc' }])}>
                      <span>{c.name}</span><small>Ascending</small>
                    </button>
                    <button type="button" className="vdb-sort-desc" title="Descending" onClick={() => onChange([{ col: c.id, dir: 'desc' }])}>↓</button>
                  </div>
                ))}
              </div>
            ) : (
              <>
                {sorts.map((st, idx) => (
                  <div key={`${st.col}-${idx}`} className="vdb-f-row">
                    <span className="vdb-f-join">{idx === 0 ? 'By' : 'Then'}</span>
                    <InlinePick
                      ariaLabel="Sort column"
                      value={st.col}
                      options={colOpts}
                      onChange={(col) => updSort(idx, { col })}
                    />
                    <InlinePick
                      ariaLabel="Sort direction"
                      value={st.dir || 'asc'}
                      options={[{ id: 'asc', label: 'Ascending ↑' }, { id: 'desc', label: 'Descending ↓' }]}
                      onChange={(dir) => updSort(idx, { dir })}
                    />
                    {sorts.length > 1 && (
                      <div className="vdb-sort-ord">
                        <button type="button" className="vdb-opt-del" disabled={idx === 0} aria-label="Move sort up" onClick={() => moveSort(idx, -1)}>↑</button>
                        <button type="button" className="vdb-opt-del" disabled={idx === sorts.length - 1} aria-label="Move sort down" onClick={() => moveSort(idx, 1)}>↓</button>
                      </div>
                    )}
                    <button type="button" className="vdb-opt-del" aria-label="Remove sort" onClick={() => delSort(idx)}><Icon n="x" /></button>
                  </div>
                ))}
                <div className="vt-pop-div" />
                <div className="vdb-pop-foot">
                  <button type="button" className="vt-pop-item" onClick={addSort}><Icon n="plus" /><span>Add sort</span></button>
                  <button type="button" className="vt-pop-item danger" onClick={() => onChange([])}>Clear sorts</button>
                </div>
              </>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function DbGroupPopover({ schema, value, onChange }) {
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  const groupable = schema.filter((c) => ['status', 'select', 'person', 'checkbox'].includes(c.type));
  const cur = groupable.find((c) => c.id === value);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl', cur && 'active')}>
        <span>Group{cur ? `: ${cur.name}` : ''}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Group by</div>
            <button type="button" className={cx('vt-pop-item', !value && 'selected')} onClick={() => { onChange(''); setOpen(false); }}>
              <span>No grouping</span>{!value && <Icon n="check" className="vt-pop-ck" />}
            </button>
            {groupable.map((c) => (
              <button key={c.id} type="button" className={cx('vt-pop-item', value === c.id && 'selected')} onClick={() => { onChange(c.id); setOpen(false); }}>
                <span>{c.name}</span>{value === c.id && <Icon n="check" className="vt-pop-ck" />}
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function DbColsPopover({ schema, hidden, onChange }) {
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  const toggle = (id) => onChange(hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id]);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl', hidden.length > 0 && 'active')}>
        <span>Properties</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Visible properties</div>
            {schema.map((c) => {
              const on = !hidden.includes(c.id);
              return (
                <button key={c.id} type="button" className={cx('vt-pop-item', on && 'selected')} onClick={() => toggle(c.id)}>
                  <span className="trunc">{c.name}</span>
                  {on && <Icon n="check" className="vt-pop-ck" />}
                </button>
              );
            })}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Notion × Airtable View Settings Popover (Row height, Peek mode, Freeze, Wrap, Color Flag) ──
function DbSettingsPopover({ view, onPatch }) {
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  const rowH = view.rowHeight || 'medium';
  const peek = view.peekMode || 'side';

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl', (view.freezeFirst || view.wrap || view.colorFlag || peek !== 'side' || rowH !== 'medium') && 'active')} title="View settings" aria-label="View settings">
        <Icon n="gear-six" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Row height</div>
            <div className="vdb-fmt-row">
              {[['short', 'Short'], ['medium', 'Medium'], ['tall', 'Tall']].map(([id, lab]) => (
                <button key={id} type="button" className={cx('vt-tag-tog', rowH === id && 'on')} onClick={() => onPatch({ rowHeight: id })}>{lab}</button>
              ))}
            </div>
            <div className="vt-pop-div" />
            <div className="vt-pop-head">Open pages in</div>
            <div className="vdb-fmt-row">
              {[['side', 'Side peek'], ['center', 'Center'], ['full', 'Full page']].map(([id, lab]) => (
                <button key={id} type="button" className={cx('vt-tag-tog', peek === id && 'on')} onClick={() => onPatch({ peekMode: id })}>{lab}</button>
              ))}
            </div>
            <div className="vt-pop-div" />
            <button type="button" className="vt-pop-item" onClick={() => onPatch({ freezeFirst: !view.freezeFirst })}>
              <span>Freeze Name column</span>
              <span className={cx('vt-sw', view.freezeFirst && 'on')} style={{ marginLeft: 'auto' }}><i /></span>
            </button>
            <button type="button" className="vt-pop-item" onClick={() => onPatch({ wrap: !view.wrap })}>
              <span>Wrap cell text</span>
              <span className={cx('vt-sw', view.wrap && 'on')} style={{ marginLeft: 'auto' }}><i /></span>
            </button>
            <button type="button" className="vt-pop-item" onClick={() => onPatch({ colorFlag: !view.colorFlag })}>
              <span>Record color flag</span>
              <span className={cx('vt-sw', view.colorFlag && 'on')} style={{ marginLeft: 'auto' }}><i /></span>
            </button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Per-Column Calculate Footer Popover (Notion + Airtable Summary Bar) ──
function computeColCalc(col, rows, mode) {
  if (!mode || mode === 'none') return '';
  if (mode === 'count_all') return `Count ${rows.length}`;
  const isFilled = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0) && v !== false;
  const vals = rows.map((r) => (col ? r.props?.[col.id] : r.title));
  const filled = vals.filter(isFilled).length;
  if (mode === 'count_values') return `${filled} filled`;
  if (mode === 'count_empty') return `${rows.length - filled} empty`;
  if (mode === 'pct_filled') return `${rows.length ? Math.round((filled / rows.length) * 100) : 0}% filled`;
  if (col?.type === 'checkbox') {
    const ck = vals.filter(Boolean).length;
    if (mode === 'checked') return `${ck} checked`;
    if (mode === 'unchecked') return `${rows.length - ck} unchecked`;
    if (mode === 'pct_checked') return `${rows.length ? Math.round((ck / rows.length) * 100) : 0}%`;
  }
  if (col?.type === 'number') {
    const nums = vals.map((v) => (v === '' || v === null || v === undefined ? NaN : Number(v))).filter((n) => !Number.isNaN(n));
    if (!nums.length) return '';
    const sum = nums.reduce((a, b) => a + b, 0);
    if (mode === 'sum') return `Sum ${fmtNumber(sum, col.format)}`;
    if (mode === 'avg') return `Avg ${fmtNumber(Math.round((sum / nums.length) * 100) / 100, col.format)}`;
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const med = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    if (mode === 'median') return `Med ${fmtNumber(Math.round(med * 100) / 100, col.format)}`;
    if (mode === 'min') return `Min ${fmtNumber(sorted[0], col.format)}`;
    if (mode === 'max') return `Max ${fmtNumber(sorted[sorted.length - 1], col.format)}`;
    if (mode === 'range') return `Range ${fmtNumber(sorted[sorted.length - 1] - sorted[0], col.format)}`;
  }
  return '';
}

function CalcPopover({ col, rows, mode, onChange }) {
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  const effMode = mode !== undefined ? mode : (col?.type === 'number' ? 'sum' : col?.type === 'checkbox' ? 'checked' : !col ? 'count_all' : 'none');
  const display = computeColCalc(col, rows, effMode);
  const opts = [
    ['none', 'None'],
    ['count_all', 'Count all'],
    ['count_values', 'Count values'],
    ['count_empty', 'Count empty'],
    ['pct_filled', 'Percent filled'],
    ...(col?.type === 'number' ? [['sum', 'Sum'], ['avg', 'Average'], ['median', 'Median'], ['min', 'Min'], ['max', 'Max'], ['range', 'Range']] : []),
    ...(col?.type === 'checkbox' ? [['checked', 'Checked'], ['unchecked', 'Unchecked'], ['pct_checked', 'Percent checked']] : []),
  ];

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vdb-calc-btn num', !display && 'empty')} title="Calculate column summary">
        {display || 'Calculate'}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Calculate</div>
            <div className="vt-pop-scroll" style={{ maxHeight: 240 }}>
              {opts.map(([id, lab]) => (
                <button key={id} type="button" className={cx('vt-pop-item', effMode === id && 'selected')} onClick={() => { onChange(id); setOpen(false); }}>
                  <span>{lab}</span>
                  {effMode === id && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Row-as-Page Right-Hand Side Peek OR Centered Modal Peek ──
function DbRowPeek({ db, row, schema, peekMode = 'side', onClose, onExpandFull, onPatchRow, onSchemaPatch, renderRowBody }) {
  const [title, setTitle] = useState(row.title || '');
  useEffect(() => { setTitle(row.title || ''); }, [row.id, row.title]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const commitTitle = () => {
    const clean = title.trim() || 'Untitled';
    if (clean !== row.title) onPatchRow(row.id, { title: clean });
  };

  return (
    <div className={cx('vt-peek-bg', peekMode === 'center' && 'is-center')} onClick={onClose}>
      <aside className={cx('vt-peek is-row-peek', peekMode === 'center' && 'is-center')} role="dialog" aria-label={row.title || 'Database entry'} onClick={(e) => e.stopPropagation()}>
        <header className="vt-peek-h">
          <div className="vt-peek-crumb">
            <span className="vt-crumb-root trunc">{db.title}</span>
          </div>
          <div className="vt-peek-acts">
            <button type="button" className="vt-ic-btn" title="Open as full page" aria-label="Open as full page" onClick={() => { onClose(); onExpandFull?.(row.id); }}>
              <Icon n="arrows-out" />
            </button>
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}>
              <Icon n="x" />
            </button>
          </div>
        </header>

        <div className="vt-peek-body">
          <input
            className="vt-peek-title"
            value={title}
            maxLength={200}
            placeholder="Untitled"
            aria-label="Row title"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />

          <dl className="vt-proplist">
            {schema.map((col) => (
              <Fragment key={col.id}>
                <dt className="trunc">{col.name}</dt>
                <dd>
                  <DbCell
                    col={col}
                    value={row.props?.[col.id]}
                    onChange={(val) => onPatchRow(row.id, { props: { [col.id]: val } })}
                    onSchemaPatch={onSchemaPatch}
                  />
                </dd>
              </Fragment>
            ))}
          </dl>

          {renderRowBody && (
            <div className="vdb-peek-doc">
              {renderRowBody(row.id)}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

// ── Helper: Notion-Grade Type-Aware Filter, Multi-Level Sort & Group Engine ──
const DB_STATUS_ORDER = { not_started: 0, in_progress: 1, in_review: 2, done: 3 };

function matchFilter(row, f, schema, s) {
  const val = f.col === '_title' ? (row.title || '') : row.props?.[f.col];
  const col = schema.find((c) => c.id === f.col);
  if (f.op === 'checked') return !!val;
  if (f.op === 'unchecked') return !val;
  const empty = val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0);
  if (f.op === 'empty') return empty;
  if (f.op === 'not_empty') return !empty;

  if (col?.type === 'date') {
    const today = iso();
    const d = typeof val === 'string' ? val.slice(0, 10) : '';
    if (f.op === 'today') return !!d && d === today;
    if (f.op === 'before_today') return !!d && d < today;
    if (f.op === 'after_today') return !!d && d > today;
    if (f.op === 'next_7') return !!d && d >= today && d <= addDays(today, 7);
    if (f.op === 'past_7') return !!d && d >= addDays(today, -7) && d <= today;
    const target = String(f.val || '').slice(0, 10);
    if (!target) return true;
    if (!d) return false;
    if (f.op === 'is') return d === target;
    if (f.op === 'before') return d < target;
    if (f.op === 'after') return d > target;
    if (f.op === 'on_or_before') return d <= target;
    if (f.op === 'on_or_after') return d >= target;
    return true;
  }

  if (col?.type === 'number') {
    if (f.val === '' || f.val === null || f.val === undefined) return true;
    const t = Number(f.val);
    if (Number.isNaN(t)) return true;
    if (empty || Number.isNaN(Number(val))) return false;
    const n = Number(val);
    if (f.op === 'eq' || f.op === 'is') return n === t;
    if (f.op === 'neq' || f.op === 'is_not') return n !== t;
    if (f.op === 'gt') return n > t;
    if (f.op === 'gte') return n >= t;
    if (f.op === 'lt') return n < t;
    if (f.op === 'lte') return n <= t;
    return true;
  }

  const rawTarget = String(f.val ?? '').trim();
  if (!rawTarget) return true;
  const resolvedTarget = (col?.type === 'person' && rawTarget === '__me__' ? (s?.me || '') : rawTarget).toLowerCase();

  if (col?.type === 'person') {
    const arr = Array.isArray(val) ? val : (val ? [val] : []);
    const has = arr.some((e) => String(e).toLowerCase() === resolvedTarget || (s?.person(e)?.name || '').toLowerCase().includes(resolvedTarget));
    return f.op === 'not_contains' || f.op === 'is_not' ? !has : has;
  }

  if (col?.type === 'select' || col?.type === 'multi') {
    const arr = Array.isArray(val) ? val : (val ? [val] : []);
    const has = arr.some((id) => {
      const opt = (col.options || []).find((o) => o.id === id);
      return String(id).toLowerCase() === resolvedTarget || (opt?.label || '').toLowerCase() === resolvedTarget || (opt?.label || '').toLowerCase().includes(resolvedTarget);
    });
    return f.op === 'not_contains' || f.op === 'is_not' ? !has : has;
  }

  if (col?.type === 'status') {
    const cur = String(val || 'not_started').toLowerCase();
    return f.op === 'is_not' || f.op === 'not_contains' ? cur !== resolvedTarget : cur === resolvedTarget;
  }

  const sVal = String(val ?? '').toLowerCase();
  if (f.op === 'is') return sVal === resolvedTarget;
  if (f.op === 'is_not') return sVal !== resolvedTarget;
  if (f.op === 'not_contains') return !sVal.includes(resolvedTarget);
  if (f.op === 'starts_with') return sVal.startsWith(resolvedTarget);
  if (f.op === 'ends_with') return sVal.endsWith(resolvedTarget);
  return sVal.includes(resolvedTarget);
}

function sortKeyOf(row, colId, col, s) {
  const raw = colId === '_title' ? (row.title || '') : row.props?.[colId];
  const empty = raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0);
  if (empty && col?.type !== 'checkbox' && col?.type !== 'status') return { empty: true, v: '' };
  if (col?.type === 'status') return { empty: false, v: DB_STATUS_ORDER[raw || 'not_started'] ?? 0 };
  if (col?.type === 'number') {
    const n = Number(raw);
    return Number.isNaN(n) ? { empty: true, v: 0 } : { empty: false, v: n };
  }
  if (col?.type === 'checkbox') return { empty: false, v: raw ? 1 : 0 };
  if (col?.type === 'select' || col?.type === 'multi') {
    const firstId = Array.isArray(raw) ? raw[0] : raw;
    const label = (col.options || []).find((o) => o.id === firstId)?.label || String(firstId || '');
    return { empty: false, v: label.toLowerCase() };
  }
  if (col?.type === 'person') {
    const firstE = Array.isArray(raw) ? raw[0] : raw;
    return { empty: false, v: (s?.person(firstE)?.name || String(firstE || '')).toLowerCase() };
  }
  if (col?.type === 'relation') {
    return { empty: false, v: (s?.groups?.[raw]?.name || String(raw || '')).toLowerCase() };
  }
  return { empty: false, v: String(raw).toLowerCase() };
}

function compareDbRows(a, b, sorts, schema, s) {
  for (const st of sorts) {
    const col = schema.find((c) => c.id === st.col);
    const ak = sortKeyOf(a, st.col, col, s);
    const bk = sortKeyOf(b, st.col, col, s);
    if (ak.empty !== bk.empty) return ak.empty ? 1 : -1;
    if (ak.empty && bk.empty) continue;
    const mult = st.dir === 'desc' ? -1 : 1;
    const diff = typeof ak.v === 'number' && typeof bk.v === 'number'
      ? ak.v - bk.v
      : String(ak.v).localeCompare(String(bk.v));
    if (diff !== 0) return diff * mult;
  }
  return 0;
}

function groupBuckets(rows, col, s) {
  if (!col) return [{ key: '_all', label: '', color: null, rows }];
  if (col.type === 'status') {
    return DB_STATUSES.map((st) => ({
      key: st.id, label: st.label, color: st.color, hollow: st.hollow,
      rows: rows.filter((r) => (r.props?.[col.id] || 'not_started') === st.id),
      patch: { [col.id]: st.id },
    }));
  }
  if (col.type === 'select') {
    const opts = Array.isArray(col.options) ? col.options : [];
    const buckets = opts.map((o) => ({
      key: o.id, label: o.label, color: o.color,
      rows: rows.filter((r) => r.props?.[col.id] === o.id),
      patch: { [col.id]: o.id },
    }));
    buckets.push({ key: '_none', label: `No ${col.name}`, color: '#8C887F', hollow: true, rows: rows.filter((r) => !r.props?.[col.id]), patch: { [col.id]: '' } });
    return buckets;
  }
  if (col.type === 'checkbox') {
    return [
      { key: 'yes', label: `${col.name}: Checked`, color: '#07A11C', rows: rows.filter((r) => !!r.props?.[col.id]), patch: { [col.id]: true } },
      { key: 'no', label: `${col.name}: Unchecked`, color: '#8C887F', hollow: true, rows: rows.filter((r) => !r.props?.[col.id]), patch: { [col.id]: false } },
    ];
  }
  if (col.type === 'person') {
    const seen = new Set();
    rows.forEach((r) => (Array.isArray(r.props?.[col.id]) ? r.props[col.id] : []).forEach((e) => seen.add(e)));
    const buckets = [...seen].map((e) => ({
      key: e, label: s.person(e).name, color: '#025BE0',
      rows: rows.filter((r) => Array.isArray(r.props?.[col.id]) && r.props[col.id].includes(e)),
      patch: { [col.id]: [e] },
    }));
    buckets.push({ key: '_un', label: 'Unassigned', color: '#8C887F', hollow: true, rows: rows.filter((r) => !(Array.isArray(r.props?.[col.id]) && r.props[col.id].length)), patch: { [col.id]: [] } });
    return buckets;
  }
  return [{ key: '_all', label: '', color: null, rows }];
}

// ── Monthly Calendar View ──
function DbCalendarView({ rows, dateCol, onOpenRow, onNewOnDate }) {
  const today = iso();
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const firstDow = (new Date(ym.y, ym.m, 1).getDay() + 6) % 7; // Mon=0
  const daysInMonth = new Date(ym.y, ym.m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const pad = (n) => String(n).padStart(2, '0');
    cells.push(`${ym.y}-${pad(ym.m + 1)}-${pad(d)}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const monthLabel = new Date(ym.y, ym.m, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const shift = (delta) => setYm(({ y, m }) => { const d = new Date(y, m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  return (
    <div className="vdb-cal">
      <div className="vdb-cal-head">
        <strong>{monthLabel}</strong>
        <span className="vdb-cal-prop">{dateCol ? `By ${dateCol.name}` : 'Add a Date column to plot entries'}</span>
        <div className="vdb-cal-nav">
          <button type="button" className="vt-ctl" onClick={() => setYm({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 })}>Today</button>
          <button type="button" className="vt-ctl" aria-label="Previous month" onClick={() => shift(-1)}><Icon n="caret-left" /></button>
          <button type="button" className="vt-ctl" aria-label="Next month" onClick={() => shift(1)}><Icon n="caret-right" /></button>
        </div>
      </div>
      <div className="vdb-cal-dow">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="vdb-cal-grid">
        {cells.map((ymd, idx) => {
          const dayRows = ymd && dateCol ? rows.filter((r) => r.props?.[dateCol.id] === ymd) : [];
          return (
            <div key={idx} className={cx('vdb-cal-cell', !ymd && 'out', ymd === today && 'now')}>
              {ymd && (
                <>
                  <div className="vdb-cal-top">
                    <span className="num">{Number(ymd.slice(8))}</span>
                    {dateCol && (
                      <button type="button" className="vdb-cal-add" aria-label={`Add entry on ${ymd}`} onClick={() => onNewOnDate(ymd)}>
                        <Icon n="plus" />
                      </button>
                    )}
                  </div>
                  <div className="vdb-cal-items">
                    {dayRows.map((r) => (
                      <button key={r.id} type="button" className="vdb-cal-chip trunc" onClick={() => onOpenRow(r.id)}>
                        {r.title || 'Untitled'}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── MAIN DATABASE VIEW COMPONENT (Inline OR Full-Page) ──
export default function DatabaseView({
  dbId,
  mode = 'inline', // 'inline' | 'full'
  initialViewId = null,
  onOpenPage,
  renderRowBody,
  onRemoveBlock,
}) {
  const s = useStore();
  const box = s.dbs[dbId];
  const db = box?.db || (s.pageDetails[dbId]?.page?.kind === 'database' ? s.pageDetails[dbId].page : null);
  const rows = box?.rows || (s.pageDetails[dbId]?.page?.kind === 'database' ? s.pageDetails[dbId].rows : null) || [];

  const [viewId, setViewId] = useState(initialViewId);
  const [q, setQ] = useState('');
  const [quickTitle, setQuickTitle] = useState('');
  const [peekId, setPeekId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editRowId, setEditRowId] = useState(null);
  const [editRowText, setEditRowText] = useState('');
  const [dragRowId, setDragRowId] = useState(null);
  const [overCol, setOverCol] = useState(null);
  const [overRowId, setOverRowId] = useState(null);
  const [dragColId, setDragColId] = useState(null);
  const [overColId, setOverColId] = useState(null);
  const [liveWidths, setLiveWidths] = useState({});
  const [selIds, setSelIds] = useState([]);
  const [autoOpen, setAutoOpen] = useState(false);
  const gridRef = useRef(null);
  const autoCount = (s.automations?.[`database:${dbId}`] || []).filter((a) => a.enabled).length;

  useEffect(() => { if (dbId && !s.dbs[dbId]) s.loadDb(dbId); }, [dbId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (dbId && !s.automations?.[`database:${dbId}`]) s.loadAutomations('database', dbId); }, [dbId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (db) setEditingTitle(db.title || ''); }, [db?.id, db?.title]);
  useEffect(() => {
    if (box?.missing && mode === 'inline' && onRemoveBlock) onRemoveBlock();
  }, [box?.missing, mode, onRemoveBlock]);

  const schema = useMemo(() => (Array.isArray(db?.schema) ? db.schema : []), [db?.schema]);
  const views = useMemo(
    () => (Array.isArray(db?.views) && db.views.length > 0 ? db.views : [{ id: 'v_table', name: 'Table', layout: 'table', filters: [], sorts: [], hiddenCols: [] }]),
    [db?.views],
  );
  const activeView = views.find((v) => v.id === viewId) || views[0];
  const hiddenCols = Array.isArray(activeView.hiddenCols) ? activeView.hiddenCols : [];
  const visibleCols = useMemo(() => schema.filter((c) => !hiddenCols.includes(c.id)), [schema, hiddenCols]);
  const filters = Array.isArray(activeView.filters) ? activeView.filters : [];
  const filterMatch = activeView.filterMatch === 'any' ? 'any' : 'all';
  const sorts = Array.isArray(activeView.sorts) ? activeView.sorts : [];

  const patchSchema = (nextSchema) => s.saveDbMeta(dbId, { schema: nextSchema });
  const patchCol = (colId, patch) => patchSchema(schema.map((c) => (c.id === colId ? { ...c, ...patch } : c)));
  const deleteCol = (colId) => patchSchema(schema.filter((c) => c.id !== colId));
  const addCol = (col) => patchSchema([...schema, col]);

  const patchActiveView = (patch) => {
    const next = views.map((v) => (v.id === activeView.id ? { ...v, ...patch } : v));
    s.saveDbMeta(dbId, { views: next });
  };
  const addView = (layoutObj) => {
    const firstGroup = schema.find((c) => c.type === 'status' || c.type === 'select')?.id || '';
    const firstDate = schema.find((c) => c.type === 'date')?.id || '';
    const nv = {
      id: `v_${Date.now().toString(36)}`,
      name: layoutObj.label,
      layout: layoutObj.id,
      ...(layoutObj.id === 'board' && firstGroup ? { groupBy: firstGroup } : {}),
      ...(layoutObj.id === 'calendar' && firstDate ? { dateProp: firstDate } : {}),
      filters: [], sorts: [], hiddenCols: [],
    };
    s.saveDbMeta(dbId, { views: [...views, nv] });
    setViewId(nv.id);
  };
  const removeView = (id) => {
    if (views.length <= 1) return;
    const next = views.filter((v) => v.id !== id);
    s.saveDbMeta(dbId, { views: next });
    if (activeView.id === id) setViewId(next[0].id);
  };

  // Apply Search, Compound Filters (And/Or) & Multi-Level Sorts
  const shownRows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let list = rows.filter((r) => {
      if (ql) {
        const hay = `${r.title || ''} ${Object.values(r.props || {}).flat().join(' ')}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      if (filters.length > 0) {
        if (filterMatch === 'any') {
          if (!filters.some((f) => matchFilter(r, f, schema, s))) return false;
        } else if (!filters.every((f) => matchFilter(r, f, schema, s))) {
          return false;
        }
      }
      return true;
    });
    if (sorts.length > 0) {
      list = [...list].sort((a, b) => compareDbRows(a, b, sorts, schema, s));
    }
    return list;
  }, [rows, q, filters, filterMatch, sorts, schema, s]);

  const groupColId = activeView.layout === 'board'
    ? (activeView.groupBy || schema.find((c) => c.type === 'status' || c.type === 'select')?.id || '')
    : (activeView.groupBy || '');
  const groupCol = schema.find((c) => c.id === groupColId) || null;
  const dateCol = schema.find((c) => c.id === activeView.dateProp) || schema.find((c) => c.type === 'date') || null;
  const buckets = useMemo(() => groupBuckets(shownRows, groupCol, s), [shownRows, groupCol, s]);

  const createRow = async (title = 'Untitled', props = {}, openPeek = false) => {
    const created = await s.saveDbRow(dbId, null, { title, props });
    if (created && openPeek) setPeekId(created.id);
    return created;
  };

  const patchRow = (rowId, patch) => s.saveDbRow(dbId, rowId, patch);

  // WAI-ARIA roving arrow-key navigation + Spacebar to expand active row (Airtable shortcut)
  const onGridKeyDown = (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const cell = e.target?.closest?.('[data-cell]');
    if (!cell || !gridRef.current) return;
    if (e.key === ' ' && cell.dataset.rowId) {
      e.preventDefault();
      openRow(cell.dataset.rowId);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const [r, c] = cell.dataset.cell.split(':').map(Number);
    const nr = e.key === 'ArrowDown' ? r + 1 : e.key === 'ArrowUp' ? r - 1 : r;
    const nc = e.key === 'ArrowRight' ? c + 1 : e.key === 'ArrowLeft' ? c - 1 : c;
    const next = gridRef.current.querySelector(`[data-cell="${nr}:${nc}"]`);
    if (next) {
      e.preventDefault();
      (next.querySelector('button,a,input') || next).focus();
    }
  };

  const peekMode = activeView.peekMode || 'side';
  const rowHeight = activeView.rowHeight || 'medium';
  const openRow = (id) => {
    if (peekMode === 'full' && onOpenPage) onOpenPage(id);
    else setPeekId(id);
  };

  const startColResize = (col, e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const baseW = liveWidths[col.id] || col.width || (col.type === 'checkbox' ? 76 : col.type === 'number' ? 118 : 148);
    let latest = baseW;
    const onMove = (ev) => {
      latest = Math.max(72, Math.min(420, Math.round(baseW + (ev.clientX - startX))));
      setLiveWidths((w) => ({ ...w, [col.id]: latest }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      patchCol(col.id, { width: latest });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const reorderCols = (fromId, toId) => {
    if (!fromId || !toId || fromId === toId) return;
    const a = schema.findIndex((c) => c.id === fromId);
    const b = schema.findIndex((c) => c.id === toId);
    if (a < 0 || b < 0) return;
    const next = [...schema];
    const [moved] = next.splice(a, 1);
    next.splice(b, 0, moved);
    patchSchema(next);
  };

  const reorderRows = async (fromId, toId) => {
    if (!fromId || !toId || fromId === toId) return;
    const ordered = [...rows].sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
    const a = ordered.findIndex((r) => r.id === fromId);
    const b = ordered.findIndex((r) => r.id === toId);
    if (a < 0 || b < 0) return;
    const [moved] = ordered.splice(a, 1);
    ordered.splice(b, 0, moved);
    await Promise.all(ordered.map((r, i) => (r.pos !== i ? patchRow(r.id, { pos: i }) : null)));
  };

  const toggleSel = (id) => setSelIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const bulkDelete = async () => {
    const ids = [...selIds];
    setSelIds([]);
    await Promise.all(ids.map((id) => s.deleteDbRow(dbId, id)));
    s.say(`Deleted ${ids.length} ${ids.length === 1 ? 'row' : 'rows'}`);
  };
  const bulkSetStatus = async (statusId) => {
    const stCol = schema.find((c) => c.type === 'status');
    if (!stCol) return;
    const ids = [...selIds];
    setSelIds([]);
    await Promise.all(ids.map((id) => patchRow(id, { props: { [stCol.id]: statusId } })));
    s.say(`Updated ${ids.length} ${ids.length === 1 ? 'row' : 'rows'}`);
  };

  const rowFlagColor = (r) => {
    if (!activeView.colorFlag) return null;
    const stCol = schema.find((c) => c.type === 'status');
    if (stCol && r.props?.[stCol.id]) return DB_STATUS_MAP[r.props[stCol.id]]?.color || null;
    const selCol = schema.find((c) => c.type === 'select');
    if (selCol && r.props?.[selCol.id]) return (selCol.options || []).find((o) => o.id === r.props[selCol.id])?.color || null;
    return null;
  };

  if (box?.missing) {
    return (
      <div className={cx('vdb-shell vdb-missing', mode === 'inline' && 'inline')}>
        <span>This database was deleted.</span>
        {onRemoveBlock && (
          <button type="button" className="vt-ctl" onClick={onRemoveBlock}>
            <Icon n="x" /><span>Remove block</span>
          </button>
        )}
      </div>
    );
  }
  if (!db) {
    return (
      <div className={cx('vdb-shell', mode === 'inline' && 'inline')}>
        <p className="vdb-loading">Loading database…</p>
      </div>
    );
  }

  const peekRow = peekId ? rows.find((r) => r.id === peekId) : null;
  const colW = (c) => liveWidths[c.id] || c.width || (c.type === 'checkbox' ? 76 : c.type === 'number' ? 118 : 148);
  const nameW = liveWidths._name || activeView.nameWidth || 244;
  const colTemplate = `${nameW}px ${visibleCols.map((c) => `${colW(c)}px`).join(' ')} 42px`;
  const minTableW = nameW + visibleCols.reduce((a, c) => a + colW(c), 0) + 42;
  const calcs = activeView.calcs || {};
  const setColCalc = (colKey, m) => patchActiveView({ calcs: { ...calcs, [colKey]: m } });

  return (
    <div className={cx('vdb-shell', mode === 'inline' ? 'inline' : 'full')} contentEditable={false}>
      {/* Database Title Bar */}
      <div className="vdb-top">
        <div className="vdb-title-area">
          <Icon n="table" className="vdb-ic" />
          <input
            className="vdb-title-inp"
            value={editingTitle}
            maxLength={120}
            aria-label="Database title"
            placeholder="Untitled database"
            onChange={(e) => setEditingTitle(e.target.value)}
            onBlur={() => { const clean = editingTitle.trim() || 'Untitled database'; if (clean !== db.title) s.saveDbMeta(dbId, { title: clean }); }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          <span className="vdb-cnt num">{shownRows.length}</span>
        </div>
        <div className="vdb-top-acts">
          {mode === 'inline' && onOpenPage && (
            <button type="button" className="vt-ctl" title="Open as full page" onClick={() => onOpenPage(dbId)}>
              <Icon n="arrows-out" /><span>Full page</span>
            </button>
          )}
          {mode === 'inline' && onRemoveBlock && (
            <button type="button" className="vt-ctl" title="Remove database block from page" aria-label="Remove inline block" onClick={onRemoveBlock}>
              <Icon n="x" />
            </button>
          )}
          <button type="button" className="btn orange vt-sm-cta" onClick={() => createRow('Untitled', {}, true)}>
            <Icon n="plus" /><span>New</span>
          </button>
        </div>
      </div>

      {/* View Switcher + Filter / Sort / Group / Properties Toolbar */}
      <div className="vt-vbar vdb-vbar">
        <div className="vdb-views">
          <GlidingTabs
            items={views.map((v) => ({ id: v.id, label: v.name }))}
            value={activeView.id}
            onChange={setViewId}
            label="Database views"
          />
          <AddViewPopover onAdd={addView} />
          {views.length > 1 && (
            <button type="button" className="vdb-del-view" title={`Delete ${activeView.name} view`} aria-label={`Delete ${activeView.name} view`} onClick={() => removeView(activeView.id)}>
              <Icon n="x" />
            </button>
          )}
        </div>
        <div className="vt-ctls">
          <label className="vt-search">
            <Icon n="magnifying-glass" />
            <input value={q} placeholder="Search…" aria-label="Search database" onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" aria-label="Clear" onClick={() => setQ('')}><Icon n="x" /></button>}
          </label>
          <DbFilterPopover
            schema={schema}
            filters={filters}
            filterMatch={filterMatch}
            onChange={(next) => patchActiveView({ filters: next })}
            onMatchChange={(next) => patchActiveView({ filterMatch: next })}
          />
          <DbSortPopover schema={schema} sorts={sorts} onChange={(next) => patchActiveView({ sorts: next })} />
          {(activeView.layout === 'table' || activeView.layout === 'board') && (
            <DbGroupPopover schema={schema} value={groupColId} onChange={(next) => patchActiveView({ groupBy: next })} />
          )}
          <DbColsPopover schema={schema} hidden={hiddenCols} onChange={(next) => patchActiveView({ hiddenCols: next })} />
          <button
            type="button"
            className={cx('vt-ctl va-trig-btn', autoCount > 0 && 'active')}
            title="Database automations"
            aria-label="Database automations"
            onClick={() => setAutoOpen(true)}
          >
            <span aria-hidden="true">⚡</span>
            <span>Automate</span>
            {autoCount > 0 && <em className="num">{autoCount}</em>}
          </button>
          <DbSettingsPopover view={activeView} onPatch={patchActiveView} />
        </div>
      </div>

      {/* Notion-Style Active Filter & Sort Pill Strip */}
      {(filters.length > 0 || sorts.length > 0) && (
        <div className="vdb-active-bar" role="region" aria-label="Active filters and sorts">
          {sorts.map((st, idx) => {
            const colName = st.col === '_title' ? 'Name' : (schema.find((c) => c.id === st.col)?.name || st.col);
            return (
              <span key={`s-${st.col}-${idx}`} className="vdb-pill is-sort">
                <button
                  type="button"
                  className="vdb-pill-b"
                  title="Flip sort direction"
                  onClick={() => patchActiveView({ sorts: sorts.map((x, i) => (i === idx ? { ...x, dir: x.dir === 'desc' ? 'asc' : 'desc' } : x)) })}
                >
                  <span>{st.dir === 'desc' ? '↓' : '↑'} {colName}</span>
                </button>
                <button
                  type="button"
                  className="vdb-pill-x"
                  aria-label={`Remove ${colName} sort`}
                  onClick={() => patchActiveView({ sorts: sorts.filter((_, i) => i !== idx) })}
                >
                  <Icon n="x" />
                </button>
              </span>
            );
          })}
          {sorts.length > 0 && filters.length > 0 && <span className="vdb-pill-sep" aria-hidden="true" />}
          {filters.map((f, idx) => {
            const allCols = [{ id: '_title', name: 'Name', type: 'text' }, ...schema];
            return (
              <Fragment key={f.id}>
                {idx > 0 && (
                  <button
                    type="button"
                    className="vdb-pill-join"
                    title="Switch between And / Or"
                    onClick={() => patchActiveView({ filterMatch: filterMatch === 'any' ? 'all' : 'any' })}
                  >
                    {filterMatch === 'any' ? 'Or' : 'And'}
                  </button>
                )}
                <span className="vdb-pill">
                  <span className="vdb-pill-t trunc">{describeFilterRule(f, allCols, s)}</span>
                  <button
                    type="button"
                    className="vdb-pill-x"
                    aria-label="Remove filter"
                    onClick={() => patchActiveView({ filters: filters.filter((x) => x.id !== f.id) })}
                  >
                    <Icon n="x" />
                  </button>
                </span>
              </Fragment>
            );
          })}
          <button
            type="button"
            className="vdb-pill-clr"
            onClick={() => patchActiveView({ filters: [], sorts: [] })}
          >
            Reset
          </button>
        </div>
      )}

      {/* Multi-row Bulk Action Bar */}
      {selIds.length > 0 && (
        <div className="vdb-bulk-bar" role="region" aria-label="Selected rows actions">
          <strong className="num">{selIds.length} selected</strong>
          {schema.some((c) => c.type === 'status') && (
            <div className="vdb-bulk-st">
              {DB_STATUSES.map((st) => (
                <button key={st.id} type="button" className="vt-ctl" onClick={() => bulkSetStatus(st.id)}>
                  <span className={cx('vt-sq', st.hollow && 'hollow')} style={{ '--sqc': st.color, width: 7, height: 7 }} />
                  <span>{st.label}</span>
                </button>
              ))}
            </div>
          )}
          <button type="button" className="vt-ctl vdb-bulk-del" onClick={bulkDelete}><Icon n="trash" /><span>Delete</span></button>
          <button type="button" className="vt-ctl" onClick={() => setSelIds([])}>Cancel</button>
        </div>
      )}

      {/* Active Layout Renderer */}
      <div className="vdb-body">
        {activeView.layout === 'table' && (
          <div className={cx('vdb-table-wrap', activeView.freezeFirst && 'freeze-first', activeView.wrap && 'is-wrap', `rh-${rowHeight}`)} ref={gridRef} onKeyDown={onGridKeyDown}>
            <div className="vt-sheet vdb-sheet" style={{ '--vt-cols': colTemplate, minWidth: `${minTableW}px` }} role="grid" aria-label={db.title}>
              <div className="vt-thead" role="row">
                <div className="vt-th vdb-th vdb-th-name" role="columnheader">
                  <span className="vdb-th-k" aria-hidden="true">Aa</span>
                  <span>Name</span>
                  <div
                    className="vdb-col-resizer"
                    title="Drag to resize column"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      const startX = e.clientX;
                      let latest = nameW;
                      const onMove = (ev) => {
                        latest = Math.max(160, Math.min(520, Math.round(nameW + (ev.clientX - startX))));
                        setLiveWidths((w) => ({ ...w, _name: latest }));
                      };
                      const onUp = () => {
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                        patchActiveView({ nameWidth: latest });
                      };
                      window.addEventListener('pointermove', onMove);
                      window.addEventListener('pointerup', onUp);
                    }}
                  />
                </div>
                {visibleCols.map((col) => (
                  <div
                    key={col.id}
                    className={cx('vt-th vdb-th', overColId === col.id && 'col-over')}
                    role="columnheader"
                    draggable
                    onDragStart={(e) => { setDragColId(col.id); e.dataTransfer.setData('text/plain', col.id); }}
                    onDragOver={(e) => { if (dragColId && dragColId !== col.id) { e.preventDefault(); setOverColId(col.id); } }}
                    onDragLeave={() => setOverColId(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setOverColId(null);
                      if (dragColId) reorderCols(dragColId, col.id);
                      setDragColId(null);
                    }}
                    onDragEnd={() => { setDragColId(null); setOverColId(null); }}
                  >
                    <ColumnMenu
                      col={col}
                      onPatch={(p) => patchCol(col.id, p)}
                      onSort={(dir) => patchActiveView({ sorts: [{ col: col.id, dir }] })}
                      onHide={() => patchActiveView({ hiddenCols: [...hiddenCols, col.id] })}
                      onDelete={() => deleteCol(col.id)}
                    />
                    <div className="vdb-col-resizer" title="Drag to resize column" onPointerDown={(e) => startColResize(col, e)} />
                  </div>
                ))}
                <div className="vt-th vdb-th-add" role="columnheader">
                  <AddColumnPopover onAdd={addCol} />
                </div>
              </div>

              <div className="vt-tbody">
                {buckets.map((bk) => (
                  <Fragment key={bk.key}>
                    {groupCol && (
                      <div className="vt-grp-h">
                        <span className={cx('vt-sq', bk.hollow && 'hollow')} style={{ '--sqc': bk.color || '#8C887F', width: 8, height: 8 }} />
                        <strong>{bk.label}</strong>
                        <span className="num">{bk.rows.length}</span>
                      </div>
                    )}
                    {bk.rows.map((r, rIdx) => {
                      const flag = rowFlagColor(r);
                      const isSel = selIds.includes(r.id);
                      return (
                        <div
                          key={r.id}
                          className={cx('vt-row vdb-row', peekId === r.id && 'is-open', isSel && 'is-sel', overRowId === r.id && 'row-over')}
                          style={flag ? { '--row-flag': flag } : undefined}
                          role="row"
                          onDragOver={(e) => { if (dragRowId && dragRowId !== r.id) { e.preventDefault(); setOverRowId(r.id); } }}
                          onDragLeave={() => setOverRowId(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setOverRowId(null);
                            if (dragRowId && dragRowId !== r.id) reorderRows(dragRowId, r.id);
                            setDragRowId(null);
                          }}
                        >
                          <div className="vt-c vt-c-task vdb-c-name" role="gridcell" data-cell={`${rIdx}:0`} data-row-id={r.id}>
                            <span
                              className="vdb-row-drag"
                              draggable
                              title="Drag to reorder row"
                              onDragStart={(e) => { setDragRowId(r.id); e.dataTransfer.setData('text/plain', r.id); }}
                              onDragEnd={() => { setDragRowId(null); setOverRowId(null); }}
                            >
                              ⋮⋮
                            </span>
                            <button
                              type="button"
                              className={cx('vdb-row-sel', isSel && 'on')}
                              aria-label={isSel ? `Deselect ${r.title}` : `Select ${r.title}`}
                              onClick={(e) => { e.stopPropagation(); toggleSel(r.id); }}
                            >
                              {isSel && <Icon n="check" />}
                            </button>
                            <Icon n={r.has_body ? 'file-text' : 'caret-right'} className="vp-row-ic" />
                            {editRowId === r.id ? (
                              <input
                                className="vdb-inp"
                                autoFocus
                                value={editRowText}
                                onChange={(e) => setEditRowText(e.target.value)}
                                onBlur={() => {
                                  const clean = editRowText.trim() || 'Untitled';
                                  setEditRowId(null);
                                  if (clean !== r.title) patchRow(r.id, { title: clean });
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') e.currentTarget.blur();
                                  else if (e.key === 'Escape') setEditRowId(null);
                                }}
                              />
                            ) : (
                              <button type="button" className="vdb-title-btn trunc" onClick={() => { setEditRowId(r.id); setEditRowText(r.title || ''); }}>
                                {r.title || 'Untitled'}
                              </button>
                            )}
                            <button type="button" className="vt-open-cue" title="Open (or press Space)" onClick={() => openRow(r.id)}>Open</button>
                          </div>
                          {visibleCols.map((col, cIdx) => (
                            <div key={col.id} className="vt-c" role="gridcell" data-cell={`${rIdx}:${cIdx + 1}`} data-row-id={r.id}>
                              <DbCell
                                col={col}
                                value={r.props?.[col.id]}
                                onChange={(val) => patchRow(r.id, { props: { [col.id]: val } })}
                                onSchemaPatch={patchCol}
                                compact
                              />
                            </div>
                          ))}
                          <div className="vt-c vdb-c-del" role="gridcell">
                            <button type="button" className="vt-com-del" aria-label={`Delete ${r.title}`} onClick={() => s.deleteDbRow(dbId, r.id)}>
                              <Icon n="trash" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </Fragment>
                ))}

                {/* Inline Quick-Add Row */}
                <form
                  className="vt-qadd"
                  style={{ paddingLeft: 18 }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!quickTitle.trim()) return;
                    const t = quickTitle.trim();
                    setQuickTitle('');
                    await createRow(t, {});
                  }}
                >
                  <Icon n="plus" />
                  <input value={quickTitle} maxLength={200} placeholder="New row… press Enter to add" onChange={(e) => setQuickTitle(e.target.value)} />
                  {quickTitle.trim() && <button type="submit" className="btn dark">Add</button>}
                </form>

                {/* Notion × Airtable Per-Column Calculate Footer Bar */}
                {shownRows.length > 0 && (
                  <div className="vdb-foot" style={{ gridTemplateColumns: colTemplate }}>
                    <div className="vdb-foot-c">
                      <CalcPopover col={null} rows={shownRows} mode={calcs._name} onChange={(m) => setColCalc('_name', m)} />
                    </div>
                    {visibleCols.map((col) => (
                      <div key={col.id} className="vdb-foot-c">
                        <CalcPopover col={col} rows={shownRows} mode={calcs[col.id]} onChange={(m) => setColCalc(col.id, m)} />
                      </div>
                    ))}
                    <div className="vdb-foot-c" />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeView.layout === 'board' && (
          <div className="vt-board vdb-board">
            {buckets.map((bk) => (
              <section
                key={bk.key}
                className={cx('vt-col', overCol === bk.key && 'over')}
                onDragOver={(e) => { e.preventDefault(); if (overCol !== bk.key) setOverCol(bk.key); }}
                onDragLeave={() => setOverCol(null)}
                onDrop={(e) => {
                  e.preventDefault(); setOverCol(null);
                  const rid = dragRowId || e.dataTransfer.getData('text/plain');
                  setDragRowId(null);
                  if (rid && bk.patch) patchRow(rid, { props: bk.patch });
                }}
              >
                <header className="vt-col-h">
                  <span className={cx('vt-sq', bk.hollow && 'hollow')} style={{ '--sqc': bk.color || '#8C887F', width: 8, height: 8 }} />
                  <strong>{bk.label || 'All'}</strong>
                  <span className="num">{bk.rows.length}</span>
                </header>
                <div className="vt-cards">
                  {bk.rows.map((r) => (
                    <article
                      key={r.id}
                      className={cx('vt-card', dragRowId === r.id && 'dragging', peekId === r.id && 'is-open')}
                      draggable
                      onDragStart={(e) => { setDragRowId(r.id); e.dataTransfer.setData('text/plain', r.id); }}
                      onDragEnd={() => { setDragRowId(null); setOverCol(null); }}
                      onClick={() => openRow(r.id)}
                    >
                      <h4>{r.title || 'Untitled'}</h4>
                      <div className="vdb-card-props">
                        {visibleCols.filter((c) => c.id !== groupColId).slice(0, 4).map((col) => {
                          const v = r.props?.[col.id];
                          if (v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length)) return null;
                          return (
                            <div key={col.id} className="vdb-card-prop">
                              <DbCell col={col} value={v} onChange={(val) => patchRow(r.id, { props: { [col.id]: val } })} onSchemaPatch={patchCol} compact />
                            </div>
                          );
                        })}
                      </div>
                    </article>
                  ))}
                  <button type="button" className="vdb-board-add" onClick={() => createRow('Untitled', bk.patch || {}, true)}>
                    <Icon n="plus" /><span>New</span>
                  </button>
                </div>
              </section>
            ))}
          </div>
        )}

        {activeView.layout === 'list' && (
          <div className="vdb-list">
            {shownRows.map((r) => (
              <div key={r.id} className="vdb-list-row" onClick={() => openRow(r.id)}>
                <Icon n="file-text" className="vp-row-ic" />
                <strong className="trunc">{r.title || 'Untitled'}</strong>
                <div className="vdb-list-props">
                  {visibleCols.slice(0, 4).map((col) => (
                    <DbCell key={col.id} col={col} value={r.props?.[col.id]} onChange={(val) => patchRow(r.id, { props: { [col.id]: val } })} onSchemaPatch={patchCol} compact />
                  ))}
                </div>
              </div>
            ))}
            {!shownRows.length && <EmptyTasks title="No entries yet" text="Click New to add the first page to this database." />}
          </div>
        )}

        {activeView.layout === 'gallery' && (
          <div className="vdb-gallery">
            {shownRows.map((r) => (
              <article key={r.id} className="vdb-gal-card" onClick={() => openRow(r.id)}>
                <div className="vdb-gal-top">
                  <Icon n="file-text" />
                  <small>{dayName(r.upd || r.at)}</small>
                </div>
                <h4>{r.title || 'Untitled'}</h4>
                <div className="vdb-card-props">
                  {visibleCols.slice(0, 4).map((col) => {
                    const v = r.props?.[col.id];
                    if (v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length)) return null;
                    return (
                      <div key={col.id} className="vdb-card-prop">
                        <DbCell col={col} value={v} onChange={(val) => patchRow(r.id, { props: { [col.id]: val } })} onSchemaPatch={patchCol} compact />
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
            <button type="button" className="vdb-gal-new" onClick={() => createRow('Untitled', {}, true)}>
              <Icon n="plus" /><span>New entry</span>
            </button>
          </div>
        )}

        {activeView.layout === 'calendar' && (
          <DbCalendarView
            rows={shownRows}
            dateCol={dateCol}
            onOpenRow={(id) => openRow(id)}
            onNewOnDate={(ymd) => createRow('Untitled', dateCol ? { [dateCol.id]: ymd } : {}, true)}
          />
        )}
      </div>

      {/* Database Automations Drawer */}
      {autoOpen && (
        <AutomationsDrawer
          scope="database"
          targetId={dbId}
          title={db.title}
          schema={schema}
          onClose={() => setAutoOpen(false)}
        />
      )}

      {/* Row-as-Page Side Peek or Center Peek */}
      {peekRow && (
        <DbRowPeek
          db={db}
          row={peekRow}
          schema={schema}
          peekMode={peekMode}
          onClose={() => setPeekId(null)}
          onExpandFull={onOpenPage}
          onPatchRow={patchRow}
          onSchemaPatch={patchCol}
          renderRowBody={renderRowBody}
        />
      )}
    </div>
  );
}
