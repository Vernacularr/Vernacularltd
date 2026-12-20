// Crafted @base-ui/react filter primitives for /team's Studio Dark command well.
// Replaces exposed raw <select> and mm/dd/yyyy <input type="date"> boxes everywhere.
import { useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { today, addDays, initialOf } from './shared.js';

export function SearchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <circle cx="7" cy="7" r="4.75" />
      <path d="m10.8 10.8 3.2 3.2" />
    </svg>
  );
}

export function ChevronIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 4.5 6 7.5 9 4.5" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 7.5 5.5 10.5 11.5 3.5" />
    </svg>
  );
}

export function UserIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="5.5" r="2.75" />
      <path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5" />
    </svg>
  );
}

export function CalendarIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="3" width="12" height="11" rx="2" />
      <path d="M5 1.75V4.25M11 1.75V4.25M2 6.75H14" />
    </svg>
  );
}

export function FilterIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 4h11M4.5 8h7M6.5 12h3" />
    </svg>
  );
}

/**
 * Origin-aware Base UI filter popover.
 * options: [{ value, label, sub?, count?, web? }]
 */
export function FilterPopover({
  heading,
  icon = 'filter', // 'user' | 'filter' | 'none'
  value,
  defaultValue,
  options,
  onChange,
  showAvatar = false,
  align = 'end',
  ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value) || options[0] || { value: '', label: 'Any' };
  const active = value !== defaultValue;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className="tm-pop-group">
        <Popover.Trigger className={`tm-pop-trigger${active ? ' is-active' : ''}`} aria-label={ariaLabel || heading}>
          {icon === 'user' && <UserIcon />}
          {icon === 'filter' && <FilterIcon />}
          <span className="tm-pop-val">{current.label}</span>
          <ChevronIcon />
        </Popover.Trigger>
        {active && (
          <button
            type="button"
            className="tm-pop-clear"
            aria-label={`Clear ${heading || 'filter'}`}
            onClick={() => onChange(defaultValue)}
          >
            ×
          </button>
        )}
      </div>

      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align={align} className="tm-pop-pos">
          <Popover.Popup className="tm-pop-card">
            {heading && <div className="tm-pop-head">{heading}</div>}
            <div className="tm-pop-list" role="listbox" aria-label={heading || ariaLabel}>
              {options.map((opt) => {
                const selected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`tm-pop-item${selected ? ' selected' : ''}`}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    {showAvatar && (
                      <span className={`tm-pop-av${opt.web ? ' web' : ''}`}>
                        {opt.value === defaultValue ? '∗' : initialOf(opt.label)}
                      </span>
                    )}
                    <span className="tm-pop-text">
                      <b>{opt.label}</b>
                      {opt.sub && <small>{opt.sub}</small>}
                    </span>
                    {opt.count != null && <span className="tm-pop-meta">{opt.count}</span>}
                    <span className="tm-pop-check">{selected && <CheckIcon />}</span>
                  </button>
                );
              })}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function shortDay(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/**
 * Origin-aware Base UI Date Range popover.
 * Drives exact YYYY-MM-DD `from` and `to` strings while hiding raw mm/dd/yyyy inputs behind presets.
 */
export function DateRangePopover({ from, to, onChange }) {
  const [open, setOpen] = useState(false);
  const [showCustom, setShowCustom] = useState(false);

  const now = today();
  const monthStart = `${now.slice(0, 7)}-01`;
  const presets = [
    { id: 'any', label: 'Any time', from: '', to: '' },
    { id: 'today', label: 'Today', from: now, to: now },
    { id: '7d', label: 'Last 7 days', from: addDays(now, -6), to: now },
    { id: '30d', label: 'Last 30 days', from: addDays(now, -29), to: now },
    { id: 'month', label: 'This month', from: monthStart, to: now },
  ];

  const matched = presets.find((p) => p.from === from && p.to === to);
  const active = Boolean(from || to);
  const display = matched
    ? matched.label
    : from && to
      ? `${shortDay(from)} – ${shortDay(to)}`
      : from
        ? `From ${shortDay(from)}`
        : `Until ${shortDay(to)}`;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className="tm-pop-group">
        <Popover.Trigger className={`tm-pop-trigger${active ? ' is-active' : ''}`} aria-label="Filter by date range">
          <CalendarIcon />
          <span className="tm-pop-val">{display}</span>
          <ChevronIcon />
        </Popover.Trigger>
        {active && (
          <button
            type="button"
            className="tm-pop-clear"
            aria-label="Clear date range"
            onClick={() => onChange('', '')}
          >
            ×
          </button>
        )}
      </div>

      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="end" className="tm-pop-pos">
          <Popover.Popup className="tm-pop-card tm-pop-dates">
            <div className="tm-pop-head">Date range</div>
            <div className="tm-pop-list">
              {presets.map((p) => {
                const selected = matched?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`tm-pop-item${selected ? ' selected' : ''}`}
                    onClick={() => {
                      onChange(p.from, p.to);
                      setShowCustom(false);
                      setOpen(false);
                    }}
                  >
                    <span className="tm-pop-text"><b>{p.label}</b></span>
                    <span className="tm-pop-check">{selected && <CheckIcon />}</span>
                  </button>
                );
              })}
            </div>

            <div className="tm-pop-divider" />
            <button type="button" className="tm-pop-custom-btn" onClick={() => setShowCustom((v) => !v)}>
              <span>Custom dates</span>
              <ChevronIcon />
            </button>

            {(showCustom || (active && !matched)) && (
              <div className="tm-pop-custom-grid">
                <label>
                  <span>Start</span>
                  <input type="date" value={from} onChange={(e) => onChange(e.target.value, to)} />
                </label>
                <label>
                  <span>End</span>
                  <input type="date" value={to} onChange={(e) => onChange(from, e.target.value)} />
                </label>
              </div>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
