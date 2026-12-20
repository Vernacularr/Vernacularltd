// Official Vernacular editorial illustrations (exact SVG geometry from covers.js)
// plus Emil-grade tactile UI primitives: gliding tab/nav indicators, hold-to-confirm
// destructive buttons, Studio Dark header emblems, editorial empty states, and the
// interactive Sign-in studio stage.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { objectSvg } from './covers.js';

// Official Vernacular illustration rendered cleanly as an accessible decorative SVG.
// Uses covers.js's exact brand artwork (bold #171715 outlines, crisp white fills, one brand accent).
export function VernacularIllo({ name = 'megaphone', accent = '#F75115', size = 84, className = '' }) {
  const markup = objectSvg(name, accent);
  return (
    <span
      className={`tm-illo${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

// Official 4-piece Vernacular STEP motif (exact 60x48 proportions from covers.js)
export function StepMotif({ width = 40, dark = false, className = '' }) {
  const h = Math.round((width / 60) * 48);
  const base = dark ? ['#262522', '#302F2B', '#3B3A35'] : ['#171715', '#171715', '#171715'];
  return (
    <svg className={className} width={width} height={h} viewBox="0 0 60 48" aria-hidden="true">
      <rect x="0" y="36" width="10" height="12" fill={base[0]} />
      <rect x="10" y="24" width="12" height="12" fill={base[1]} />
      <rect x="22" y="12" width="24" height="12" fill={base[2]} />
      <rect x="46" y="0" width="14" height="12" fill="#F75115" />
    </svg>
  );
}

// Quiet interactive Vernacular emblem placed in Studio Dark .tm-chrome headers
export function ChromeEmblem({ illo, accent = '#F75115', label }) {
  return (
    <div className="tm-emblem" aria-hidden="true" title={label || undefined}>
      <span className="tm-emblem-step">
        <StepMotif width={48} dark />
      </span>
      <VernacularIllo name={illo} accent={accent} size={56} className="tm-emblem-art" />
    </div>
  );
}

// Editorial Vernacular empty / zero-filter state (one-shot calm entrance, never blocks action)
export function EmptyState({ illo = 'magnifier', accent = '#F75115', title, text, action }) {
  return (
    <div className="tm-empty-card">
      <div className="tm-empty-stage" aria-hidden="true">
        <StepMotif width={44} className="tm-empty-step" />
        <VernacularIllo name={illo} accent={accent} size={96} className="tm-empty-art" />
      </div>
      {title && <h3>{title}</h3>}
      {text && <p>{text}</p>}
      {action && <div className="tm-empty-act">{action}</div>}
    </div>
  );
}

// Measures the active button inside a horizontal bar and drives a GPU-composited gliding indicator.
// First measurement snaps with transition disabled (no initial fly-in); subsequent switches glide smoothly.
export function useSlideIndicator(ref, activeKey) {
  const [box, setBox] = useState({ left: 0, top: 0, width: 0, height: 0, visible: false, animate: false });
  const seen = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = (allowAnimate) => {
      const btn = el.querySelector('button.on');
      if (!btn) { setBox((b) => (b.visible ? { ...b, visible: false } : b)); return; }
      const left = btn.offsetLeft;
      const top = btn.offsetTop;
      const width = btn.offsetWidth;
      const height = btn.offsetHeight;
      setBox((prev) => {
        if (prev.left === left && prev.top === top && prev.width === width && prev.height === height && prev.visible) return prev;
        return { left, top, width, height, visible: true, animate: allowAnimate && seen.current };
      });
      seen.current = true;
    };
    measure(true);
    const onResize = () => measure(false);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(el);
    window.addEventListener('resize', onResize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [ref, activeKey]);

  return box;
}

// Studio Dark recessed tab strip with gliding Alabaster indicator pill
export function SlidingTabs({ value, items, onChange, label = 'Show' }) {
  const ref = useRef(null);
  const ind = useSlideIndicator(ref, value);

  return (
    <div ref={ref} className="tm-well-tabs has-glide" role="group" aria-label={label}>
      <span
        className={`tm-tab-glide${ind.animate ? ' is-anim' : ''}`}
        aria-hidden="true"
        style={{
          opacity: ind.visible ? 1 : 0,
          width: `${ind.width}px`,
          height: `${ind.height || 30}px`,
          transform: `translate3d(${ind.left}px, ${ind.top}px, 0)`,
        }}
      />
      {items.map((item) => {
        const active = value === item.key;
        return (
          <button
            key={item.key}
            type="button"
            className={active ? 'on' : ''}
            aria-pressed={active}
            onClick={() => onChange(item.key)}
          >
            <span>{item.label}</span>
            {item.count != null && <em>{item.count}</em>}
          </button>
        );
      })}
    </div>
  );
}

// Hold-to-confirm destructive action (replaces harsh browser window.confirm() dialogs).
// Sweeps a crisp Vernacular Orange fill left-to-right over 1.1s while held; snaps back in 200ms if released early.
export function HoldButton({
  label,
  holdingLabel = 'Keep holding…',
  disabled = false,
  duration = 1100,
  onConfirm,
  className = '',
}) {
  const [holding, setHolding] = useState(false);
  const [fired, setFired] = useState(false);
  const timer = useRef(null);

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };

  const start = (e) => {
    if (disabled || fired) return;
    if (e.type === 'pointerdown' && e.button !== 0) return;
    setHolding(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      setFired(true);
      Promise.resolve(onConfirm?.()).finally(() => setFired(false));
    }, duration);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      className={`tm-hold${holding ? ' is-holding' : ''}${className ? ` ${className}` : ''}`}
      style={{ '--hold-ms': `${duration}ms` }}
      disabled={disabled || fired}
      aria-label={`${label} (press and hold to confirm)`}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(e); } }}
      onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') cancel(); }}
      onBlur={cancel}
    >
      <span className="tm-hold-base">
        <span>{fired ? 'Working…' : label}</span>
        <small>Hold</small>
      </span>
      <span className="tm-hold-fill" aria-hidden="true">
        <span>{holdingLabel}</span>
        <small>Release to cancel</small>
      </span>
    </button>
  );
}

// Interactive Studio Dark editorial arrival stage for the /team Sign-in screen
const PILLARS = [
  {
    id: 'enquiries',
    illo: 'chat',
    accent: '#F75115',
    label: 'Enquiries',
    caption: 'Every brand brief, agency note, and creator application in one calm desk.',
  },
  {
    id: 'finance',
    illo: 'coins',
    accent: '#07A11C',
    label: 'Payouts',
    caption: 'Line manager sign-off, split creator transfers, and emailed receipts.',
  },
  {
    id: 'creators',
    illo: 'ringlight',
    accent: '#925CF8',
    label: 'Creators',
    caption: 'Shortlists, campaign forms, and community talent built across Lagos & beyond.',
  },
  {
    id: 'stories',
    illo: 'megaphone',
    accent: '#FDC319',
    label: 'Stories',
    caption: 'Articles, newsroom publishing, client invoices, and live link pages.',
  },
];

export function SignInShowcase({ mode = 'signin' }) {
  const [active, setActive] = useState(0);
  const current = PILLARS[active];

  return (
    <section className="tm-stage" aria-label="Vernacular Team Studio">
      <div className="tm-stage-top">
        <a href="/" className="tm-logo light" aria-label="Vernacular — back to vernacularltd.com" />
        <span className="tm-stage-pill">
          <i aria-hidden="true" />
          Team studio
        </span>
      </div>

      <div className="tm-stage-mid">
        <div className="tm-stage-lead">
          <StepMotif width={52} dark className="tm-stage-step" />
          <p className="tm-stage-headline">
            {mode === 'signup'
              ? 'Claim your studio seat and set a password.'
              : mode === 'forgot'
                ? 'Get a fresh link back into the desk.'
                : 'The working desk behind every Vernacular campaign.'}
          </p>
        </div>

        <div className="tm-stage-grid" role="tablist" aria-label="Inside the Vernacular team portal">
          {PILLARS.map((p, i) => {
            const on = i === active;
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={on}
                className={`tm-pillar${on ? ' is-on' : ''}`}
                style={{ '--p-accent': p.accent }}
                onClick={() => setActive(i)}
                onMouseEnter={() => setActive(i)}
              >
                <span className="tm-pillar-illo">
                  <VernacularIllo name={p.illo} accent={on ? p.accent : '#F2EEE3'} size={62} />
                </span>
                <span className="tm-pillar-label">
                  <i aria-hidden="true" />
                  {p.label}
                </span>
              </button>
            );
          })}
        </div>

        <p key={current.id} className="tm-stage-caption">
          <strong>{current.label}</strong> — {current.caption}
        </p>
      </div>

      <div className="tm-stage-foot">
        <span>We market through communities, not at them.</span>
        <a href="/">vernacularltd.com ↗</a>
      </div>
    </section>
  );
}
