// Notion / Airtable-grade Custom Database Engine (Inline & Full-Page):
// 9 Property types, 5 Switchable Views (Table, Board, List, Gallery, Calendar),
// Per-view Filter / Sort / Group / Properties / Search, Column Footer Calculations,
// WAI-ARIA arrow-key grid navigation, and Row-as-Page Side Peek.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Faces, Icon, cx, dayName, iso, useStore } from './kit.jsx';
import { DateRemindPanel, PeoplePopover, shortDate } from './TaskCells.jsx';
import { EmptyTasks, GlidingTabs } from './Tasks.jsx';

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
];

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

// ── Filter, Sort, Group & Properties Popovers ──
function DbFilterPopover({ schema, filters, onChange }) {
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  const cols = [{ id: '_title', name: 'Title', type: 'text' }, ...schema];
  const colOpts = cols.map((c) => ({ id: c.id, label: c.name }));
  const addRule = () => {
    const first = cols[1] || cols[0];
    onChange([...filters, { id: `f_${Date.now()}`, col: first.id, op: first.type === 'checkbox' ? 'checked' : 'contains', val: '' }]);
  };
  const updRule = (id, patch) => onChange(filters.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const delRule = (id) => onChange(filters.filter((f) => f.id !== id));

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl', filters.length > 0 && 'active')}>
        <span>Filter{filters.length > 0 ? ` (${filters.length})` : ''}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vdb-pop-lg" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Filter rows</div>
            {filters.length === 0 && <p className="vt-pop-empty">No active filters.</p>}
            {filters.map((f) => {
              const col = cols.find((c) => c.id === f.col) || cols[0];
              const ops = col.type === 'checkbox'
                ? [{ id: 'checked', label: 'is checked' }, { id: 'unchecked', label: 'is unchecked' }]
                : [
                    { id: 'contains', label: 'contains' },
                    { id: 'is', label: 'is' },
                    { id: 'is_not', label: 'is not' },
                    { id: 'empty', label: 'is empty' },
                    { id: 'not_empty', label: 'is not empty' },
                  ];
              const needsVal = !['empty', 'not_empty', 'checked', 'unchecked'].includes(f.op);
              return (
                <div key={f.id} className="vdb-f-row">
                  <InlinePick
                    ariaLabel="Filter column"
                    value={f.col}
                    options={colOpts}
                    onChange={(nextColId) => {
                      const nextCol = cols.find((c) => c.id === nextColId);
                      updRule(f.id, { col: nextColId, op: nextCol?.type === 'checkbox' ? 'checked' : 'contains', val: '' });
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
                        ariaLabel="Filter value"
                        value={f.val || ''}
                        placeholder="Any…"
                        options={[{ id: '', label: 'Any' }, ...DB_STATUSES.map((st) => ({ id: st.id, label: st.label }))]}
                        onChange={(val) => updRule(f.id, { val })}
                      />
                    ) : (col.type === 'select' || col.type === 'multi') ? (
                      <InlinePick
                        ariaLabel="Filter value"
                        value={f.val || ''}
                        placeholder="Any…"
                        options={[{ id: '', label: 'Any' }, ...(col.options || []).map((o) => ({ id: o.id, label: o.label }))]}
                        onChange={(val) => updRule(f.id, { val })}
                      />
                    ) : (
                      <input value={f.val || ''} placeholder="Value…" onChange={(e) => updRule(f.id, { val: e.target.value })} />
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

function DbSortPopover({ schema, sorts, onChange }) {
  const [open, setOpen] = useState(false);
  useEscClose(open, () => setOpen(false));
  const cols = [{ id: '_title', name: 'Title' }, ...schema];
  const cur = sorts[0] || null;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-ctl', cur && 'active')}>
        <span>Sort{cur ? `: ${cols.find((c) => c.id === cur.col)?.name || ''}` : ''}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Sort by</div>
            {cur && <button type="button" className="vt-pop-item danger" onClick={() => { onChange([]); setOpen(false); }}>Clear sort</button>}
            {cols.map((c) => (
              <div key={c.id} className="vdb-opt-row">
                <button type="button" className={cx('vt-pop-item', cur?.col === c.id && cur?.dir === 'asc' && 'selected')} onClick={() => { onChange([{ col: c.id, dir: 'asc' }]); setOpen(false); }}>
                  <span>{c.name}</span><small>A → Z</small>
                </button>
                <button type="button" className={cx('vdb-sort-desc', cur?.col === c.id && cur?.dir === 'desc' && 'on')} title="Descending" onClick={() => { onChange([{ col: c.id, dir: 'desc' }]); setOpen(false); }}>↓</button>
              </div>
            ))}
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

// ── Row-as-Page Right-Hand Side Peek ──
function DbRowPeek({ db, row, schema, onClose, onExpandFull, onPatchRow, onSchemaPatch, renderRowBody }) {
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
    <div className="vt-peek-bg" onClick={onClose}>
      <aside className="vt-peek is-row-peek" role="dialog" aria-label={row.title || 'Database entry'} onClick={(e) => e.stopPropagation()}>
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

// ── Helper: Filter, Sort & Group Engine ──
function matchFilter(row, f, schema) {
  const val = f.col === '_title' ? (row.title || '') : row.props?.[f.col];
  const col = schema.find((c) => c.id === f.col);
  if (f.op === 'checked') return !!val;
  if (f.op === 'unchecked') return !val;
  const empty = val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0);
  if (f.op === 'empty') return empty;
  if (f.op === 'not_empty') return !empty;
  const target = String(f.val || '').trim().toLowerCase();
  if (!target) return true;
  if (Array.isArray(val)) {
    const has = val.some((x) => String(x).toLowerCase() === target || String(x).toLowerCase().includes(target));
    return f.op === 'is_not' ? !has : has;
  }
  const sVal = String(val ?? '').toLowerCase();
  if (f.op === 'is') return sVal === target;
  if (f.op === 'is_not') return sVal !== target;
  if (col?.type === 'select' && col.options) {
    const opt = col.options.find((o) => o.id === val);
    return sVal.includes(target) || (opt?.label.toLowerCase().includes(target) ?? false);
  }
  return sVal.includes(target);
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
  const [calcMode, setCalcMode] = useState({}); // { [colId]: 'sum' | 'avg' | 'count' }
  const gridRef = useRef(null);

  useEffect(() => { if (dbId && !s.dbs[dbId]) s.loadDb(dbId); }, [dbId]); // eslint-disable-line react-hooks/exhaustive-deps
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

  // Apply Search, Filters & Sorts
  const shownRows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let list = rows.filter((r) => {
      if (ql) {
        const hay = `${r.title || ''} ${Object.values(r.props || {}).flat().join(' ')}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      for (const f of filters) if (!matchFilter(r, f, schema)) return false;
      return true;
    });
    if (sorts.length > 0) {
      const { col, dir } = sorts[0];
      const mult = dir === 'desc' ? -1 : 1;
      list = [...list].sort((a, b) => {
        const av = col === '_title' ? (a.title || '') : (a.props?.[col] ?? '');
        const bv = col === '_title' ? (b.title || '') : (b.props?.[col] ?? '');
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mult;
        return String(av).localeCompare(String(bv)) * mult;
      });
    }
    return list;
  }, [rows, q, filters, sorts, schema]);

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

  // WAI-ARIA roving arrow-key navigation across Table cells
  const onGridKeyDown = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const cell = e.target?.closest?.('[data-cell]');
    if (!cell || !gridRef.current) return;
    const [r, c] = cell.dataset.cell.split(':').map(Number);
    const nr = e.key === 'ArrowDown' ? r + 1 : e.key === 'ArrowUp' ? r - 1 : r;
    const nc = e.key === 'ArrowRight' ? c + 1 : e.key === 'ArrowLeft' ? c - 1 : c;
    const next = gridRef.current.querySelector(`[data-cell="${nr}:${nc}"]`);
    if (next) {
      e.preventDefault();
      (next.querySelector('button,a,input') || next).focus();
    }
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
  const colTemplate = `minmax(220px,1.4fr) ${visibleCols.map((c) => (c.type === 'checkbox' ? '68px' : c.type === 'number' ? '110px' : '142px')).join(' ')} 42px`;
  const minTableW = 220 + visibleCols.reduce((a, c) => a + (c.type === 'checkbox' ? 68 : c.type === 'number' ? 110 : 142), 0) + 42;

  const footerCalc = (col) => {
    if (col.type === 'checkbox') {
      const n = shownRows.filter((r) => !!r.props?.[col.id]).length;
      return `${n}/${shownRows.length}`;
    }
    if (col.type === 'number') {
      const nums = shownRows.map((r) => Number(r.props?.[col.id])).filter((n) => !Number.isNaN(n) && n !== 0);
      const m = calcMode[col.id] || 'sum';
      if (m === 'count') return `${nums.length} filled`;
      const sum = nums.reduce((a, b) => a + b, 0);
      const val = m === 'avg' ? (nums.length ? Math.round((sum / nums.length) * 100) / 100 : 0) : sum;
      return `${m === 'avg' ? 'Avg ' : 'Sum '}${fmtNumber(val, col.format)}`;
    }
    return '';
  };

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
          <DbFilterPopover schema={schema} filters={filters} onChange={(next) => patchActiveView({ filters: next })} />
          <DbSortPopover schema={schema} sorts={sorts} onChange={(next) => patchActiveView({ sorts: next })} />
          {(activeView.layout === 'table' || activeView.layout === 'board') && (
            <DbGroupPopover schema={schema} value={groupColId} onChange={(next) => patchActiveView({ groupBy: next })} />
          )}
          <DbColsPopover schema={schema} hidden={hiddenCols} onChange={(next) => patchActiveView({ hiddenCols: next })} />
        </div>
      </div>

      {/* Active Layout Renderer */}
      <div className="vdb-body">
        {activeView.layout === 'table' && (
          <div className="vdb-table-wrap" ref={gridRef} onKeyDown={onGridKeyDown}>
            <div className="vt-sheet vdb-sheet" style={{ '--vt-cols': colTemplate, minWidth: `${minTableW}px` }} role="grid" aria-label={db.title}>
              <div className="vt-thead" role="row">
                <div className="vt-th" role="columnheader">Name</div>
                {visibleCols.map((col) => (
                  <div key={col.id} className="vt-th vdb-th" role="columnheader">
                    <ColumnMenu
                      col={col}
                      onPatch={(p) => patchCol(col.id, p)}
                      onSort={(dir) => patchActiveView({ sorts: [{ col: col.id, dir }] })}
                      onHide={() => patchActiveView({ hiddenCols: [...hiddenCols, col.id] })}
                      onDelete={() => deleteCol(col.id)}
                    />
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
                    {bk.rows.map((r, rIdx) => (
                      <div key={r.id} className={cx('vt-row vdb-row', peekId === r.id && 'is-open')} role="row">
                        <div className="vt-c vt-c-task" role="gridcell" data-cell={`${rIdx}:0`}>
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
                          <button type="button" className="vt-open-cue" onClick={() => setPeekId(r.id)}>Open</button>
                        </div>
                        {visibleCols.map((col, cIdx) => (
                          <div key={col.id} className="vt-c" role="gridcell" data-cell={`${rIdx}:${cIdx + 1}`}>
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
                    ))}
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

                {/* Column Footer Calculations */}
                {shownRows.length > 0 && (
                  <div className="vdb-foot" style={{ gridTemplateColumns: colTemplate }}>
                    <div className="vdb-foot-c num">Count {shownRows.length}</div>
                    {visibleCols.map((col) => {
                      const val = footerCalc(col);
                      return (
                        <div key={col.id} className="vdb-foot-c num">
                          {col.type === 'number' ? (
                            <button
                              type="button"
                              className="vdb-calc-btn"
                              title="Click to cycle Sum / Avg / Count"
                              onClick={() => setCalcMode((m) => ({ ...m, [col.id]: m[col.id] === 'avg' ? 'count' : m[col.id] === 'count' ? 'sum' : 'avg' }))}
                            >
                              {val}
                            </button>
                          ) : val}
                        </div>
                      );
                    })}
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
                      onClick={() => setPeekId(r.id)}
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
              <div key={r.id} className="vdb-list-row" onClick={() => setPeekId(r.id)}>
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
              <article key={r.id} className="vdb-gal-card" onClick={() => setPeekId(r.id)}>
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
            onOpenRow={(id) => setPeekId(id)}
            onNewOnDate={(ymd) => createRow('Untitled', dateCol ? { [dateCol.id]: ymd } : {}, true)}
          />
        )}
      </div>

      {/* Row-as-Page Side Peek */}
      {peekRow && (
        <DbRowPeek
          db={db}
          row={peekRow}
          schema={schema}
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
