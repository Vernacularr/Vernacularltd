// Small shared pieces: icons, pictures, names, times and words.
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { objectSvg } from '../covers.js';

const RAW = import.meta.glob('./icons/*.svg', { query: '?raw', import: 'default', eager: true });
const ICONS = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k.split('/').pop().replace('.svg', ''), v.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '')]));
export const Icon = ({ n, className, label }) => (
  <svg viewBox="0 0 256 256" fill="currentColor" className={className} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} dangerouslySetInnerHTML={{ __html: ICONS[n] }} />
);
// Official 4-piece Vernacular STEP motif (exact 60x48 proportions from covers.js, tone-on-tone dark + Orange lead step)
export const Steps = () => (
  <svg viewBox="0 0 60 48" aria-hidden="true">
    <rect x="0" y="36" width="10" height="12" fill="#242320" />
    <rect x="10" y="24" width="12" height="12" fill="#2D2C28" />
    <rect x="22" y="12" width="24" height="12" fill="#373631" />
    <rect x="46" y="0" width="14" height="12" fill="#F75115" />
  </svg>
);
export const WsIllo = ({ name = 'chat', accent = '#F75115', size = 84 }) => (
  <span className="ws-illo" style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: objectSvg(name, accent) }} />
);

const Store = createContext(null);
export const StoreProvider = Store.Provider;
// every screen redraws when the store changes; the team is small, so this stays simple
export function useStore() {
  const s = useContext(Store);
  useSyncExternalStore(s.subscribe, s.version);
  return s;
}

// ── times, always Lagos ──
const TZ = 'Africa/Lagos';
const fmt = (o) => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...o }); return (d) => f.format(new Date(d)); };
const dayKey = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' });
export const iso = (d = Date.now()) => dayKey(d).split('/').reverse().join('-');
const longDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const parts = fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const mins = (d) => { const [h, m] = parts(d).split(':').map(Number); return h * 60 + m; };
export const hm = (m) => { const h = Math.floor(m / 60); return `${h > 12 ? h - 12 : h || 12}:${String(m % 60).padStart(2, '0')}`; };
export const clock = (d) => hm(mins(d));
const year = fmt({ year: 'numeric' });
export const dayName = (d) => (iso(d) === iso() ? 'Today' : longDay(d).replace(',', '') + (year(d) === year(Date.now()) ? '' : ` ${year(d)}`));
export const stamp = (d) => (iso(d) === iso() ? '' : `${dayName(d)}, `) + clock(d);
const fullTime = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
export const Time = ({ at, className = 'num', day }) => <time className={className} dateTime={at} title={fullTime(at)}>{day ? stamp(at) : clock(at)}</time>;
export const atNoon = (ymd) => new Date(`${ymd}T12:00:00+01:00`);
export const addDays = (ymd, n) => iso(atNoon(ymd).getTime() + n * 864e5);
export const weekday = (ymd) => (atNoon(ymd).getUTCDay() + 6) % 7; // Monday is 0

// ── words ──
export const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
export const some = (a, n = 3) => (a.length > n ? `${a.slice(0, n - 1).join(', ')} and ${a.length - n + 1} more` : list(a));
export const bits = (a) => a.filter(Boolean).join(', ');
export const size = (b) => { if (!b) return ''; const m = b / 1048576; return m < 0.1 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${m < 10 ? m.toFixed(1) : Math.round(m)} MB`; };
export const secs = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const cx = (...a) => a.filter(Boolean).join(' ');

// ── people ──
// Text on orange, purple, blue or green is white; text on yellow or cyan is black (Vernacular brand guide)
const COLORS = [['#F75115', '#FFFFFF'], ['#025BE0', '#FFFFFF'], ['#FDC319', '#171715'], ['#94310D', '#FFFFFF'], ['#925CF8', '#FFFFFF'], ['#10D1EB', '#171715'], ['#45433F', '#FFFFFF'], ['#CFCBC0', '#171715']];
export const colors = (p) => COLORS[((p?.n || 1) - 1) % COLORS.length];
const letters = (name) => name.trim().split(/\s+/).map((w) => w[0] || '').slice(0, 2).join('').toUpperCase();
export const dot = (p) => (p.back && p.back !== 'Not today' && p.status !== 'off' ? 'busy' : { in: 'in', busy: 'busy', brk: 'busy', off: 'off' }[p.status]);
export function statusText(p) {
  if (!p.active) return 'No longer in the workspace';
  if (p.leave) return `On leave until ${longDay(atNoon(p.leave)).split(',').pop().trim().replace(/^\w+day /, '')}`;
  if (p.back) return p.back === 'Not today' ? 'Not back today' : `Back by ${p.back}`;
  if (p.status === 'busy') return 'In a meeting';
  if (p.status === 'brk') return 'On a break';
  if (p.status === 'in') return `In since ${clock(p.day || p.since)}`;
  return p.day && iso(p.day) === iso() ? 'Finished for today' : 'Not in';
}

// finished for today or on leave: not alerted, but emailed after 30 minutes
export const resting = (p) => p.status === 'off' && !!(p.leave || (p.day && iso(p.day) === iso()));

export function Av({ p, size: s, status = true }) {
  const st = useStore();
  const [c, t] = colors(p);
  const pic = st.photo(p);
  return (
    <span className="av" aria-hidden="true" style={{ '--c': c, '--t': t, ...(s && { '--s': `${s}px` }), ...(pic && { backgroundImage: `url(${pic})` }) }}>
      {pic ? '' : letters(p.name)}{status && p.active && <i className={dot(p)} />}
    </span>
  );
}
export const Faces = ({ who, size: s = 24 }) => <span className="faces">{who.map((p) => <Av key={p.e} p={p} size={s} status={false} />)}</span>;
export function Big({ p, name = p.name, photo, className }) {
  const st = useStore();
  const [c, t] = colors(p);
  const pic = photo === undefined ? st.photo(p) : photo;
  return <span className={cx('big', className)} aria-hidden="true" style={{ '--c': c, '--t': t, ...(pic && { backgroundImage: `url(${pic})` }) }}>{pic ? '' : letters(name)}</span>;
}

// ── message text: tags, links, /team cards, @all, and readable clickable comment highlights ──
const TOKENS = /@\[([^\]\s]+)\]|(^|\s)(@all)\b|(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]’'])/g;
const TEAM_AREA = { requests: 'Payment request', invoices: 'Invoice', insights: 'Article', links: 'Links', people: 'Team access', activity: 'Activity' };
function teamLinkLabel(raw) {
  try {
    const u = new URL(raw);
    if (!/(^|\.)vernacularltd\.com$/i.test(u.hostname) && u.hostname !== window.location.hostname) return null;
    if (u.pathname !== '/team') return null;
    const v = u.searchParams.get('view');
    if (v === 'workspace') return null;
    return TEAM_AREA[v] || (u.searchParams.get('id') ? 'Enquiry' : 'Team dashboard');
  } catch { return null; }
}

function paintHighlights(segment, highlights, onHighlightClick, keyPrefix = 'hl') {
  if (!segment || !highlights?.length) return segment;
  const active = highlights.filter((h) => h && !h.resolved && (h.quote || '').trim().length >= 2);
  if (!active.length) return segment;
  const lower = segment.toLowerCase();
  const spans = [];
  for (const h of active) {
    const needle = h.quote.trim().toLowerCase();
    let idx = lower.indexOf(needle);
    while (idx >= 0) {
      const end = idx + needle.length;
      if (!spans.some((sp) => idx < sp.end && end > sp.start)) {
        spans.push({ start: idx, end, h });
      }
      idx = lower.indexOf(needle, end);
    }
  }
  if (!spans.length) return segment;
  spans.sort((a, b) => a.start - b.start);
  const parts = [];
  let cur = 0;
  spans.forEach((sp, k) => {
    if (sp.start > cur) parts.push(segment.slice(cur, sp.start));
    const piece = segment.slice(sp.start, sp.end);
    parts.push(
      <mark
        key={`${keyPrefix}-${k}`}
        className="vp-cm-hl"
        data-cm-anchor={sp.h.anchor || ''}
        role={onHighlightClick ? 'button' : undefined}
        tabIndex={onHighlightClick ? 0 : undefined}
        title="Click to view comment"
        onClick={onHighlightClick ? (e) => { e.stopPropagation(); onHighlightClick(sp.h); } : undefined}
        onKeyDown={onHighlightClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onHighlightClick(sp.h); } } : undefined}
      >
        {piece}
      </mark>,
    );
    cur = sp.end;
  });
  if (cur < segment.length) parts.push(segment.slice(cur));
  return parts;
}

export function HighlightedText({ text, threads = [], onSelect }) {
  if (!text) return null;
  const open = (threads || []).filter((th) => !th.resolved && th.quote);
  if (!open.length) return text;
  return paintHighlights(text, open, onSelect, 'ht');
}

const INLINE_MD = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|(?<!\*)\*([^*\n]+)\*(?!\*)|\[([^\]\n]+)\]\(((?:https?:\/\/|\/)[^\s)]+)\)/g;

function renderInlineRich(seg, { s, links, highlights, onHighlightClick, keyPrefix }) {
  const out = [];
  let at = 0, i = 0;
  for (const m of seg.matchAll(TOKENS)) {
    const from = m.index + (m[2]?.length || 0);
    if (from > at) out.push(<span key={`${keyPrefix}-t-${i}`}>{paintHighlights(seg.slice(at, from), highlights, onHighlightClick, `${keyPrefix}-h-${i}`)}</span>);
    if (m[1]) {
      const p = s.person(m[1]);
      out.push(<span key={`${keyPrefix}-m-${i}`} className={cx('tag', m[1] === s.me && 'mine')}>@{p.name}</span>);
    } else if (m[3]) {
      out.push(<span key={`${keyPrefix}-all-${i}`} className="tag mine">@all</span>);
    } else if (!links) {
      out.push(m[4]);
    } else {
      const teamArea = teamLinkLabel(m[4]);
      out.push(teamArea
        ? <a key={`${keyPrefix}-u-${i}`} className="team-chip" href={m[4]} target="_blank" rel="noopener noreferrer"><i aria-hidden="true" /><strong>{teamArea}</strong><span>Open in /team ↗</span></a>
        : <a key={`${keyPrefix}-u-${i}`} href={m[4]} target="_blank" rel="noopener noreferrer">{m[4].replace(/^https?:\/\/(www\.)?/, '')}</a>);
    }
    at = m.index + m[0].length; i++;
  }
  if (at < seg.length) out.push(<span key={`${keyPrefix}-end`}>{paintHighlights(seg.slice(at), highlights, onHighlightClick, `${keyPrefix}-hend`)}</span>);
  return out;
}

function renderMarkdownLine(text, opts, keyPrefix) {
  if (!text) return null;
  const out = [];
  let at = 0, i = 0;
  for (const m of text.matchAll(INLINE_MD)) {
    if (m.index > at) out.push(...renderInlineRich(text.slice(at, m.index), { ...opts, keyPrefix: `${keyPrefix}-p${i}` }));
    if (m[1] !== undefined) out.push(<code key={`${keyPrefix}-c${i}`} className="md-code">{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<strong key={`${keyPrefix}-b${i}`}>{renderInlineRich(m[2], { ...opts, keyPrefix: `${keyPrefix}-b${i}` })}</strong>);
    else if (m[3] !== undefined) out.push(<del key={`${keyPrefix}-s${i}`}>{renderInlineRich(m[3], { ...opts, keyPrefix: `${keyPrefix}-s${i}` })}</del>);
    else if (m[4] !== undefined) out.push(<em key={`${keyPrefix}-i${i}`}>{renderInlineRich(m[4], { ...opts, keyPrefix: `${keyPrefix}-i${i}` })}</em>);
    else if (m[5] !== undefined) {
      out.push(opts.links
        ? <a key={`${keyPrefix}-a${i}`} href={m[6]} className="md-link" target={m[6].startsWith('/') ? undefined : '_blank'} rel={m[6].startsWith('/') ? undefined : 'noopener noreferrer'}>{m[5]}</a>
        : m[5]);
    }
    at = m.index + m[0].length; i++;
  }
  if (at < text.length) out.push(...renderInlineRich(text.slice(at), { ...opts, keyPrefix: `${keyPrefix}-tail` }));
  return out;
}

export function Rich({ x, links = true, highlights = [], onHighlightClick }) {
  const s = useStore();
  const raw = String(x || '');
  // Normalize any plain @Full Name mentions into @[email] for display so active tags ALWAYS render orange
  const people = Object.values(s.people).sort((a, b) => b.name.length - a.name.length);
  const text = raw.includes('@') && !raw.includes('@[')
    ? people.reduce((t, p) => {
      if (!p?.name || !p?.e) return t;
      const escName = p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return t.replace(new RegExp(`@${escName}(?![\\p{L}\\p{M}])`, 'gu'), () => `@[${p.e}]`);
    }, raw)
    : raw;

  const opts = { s, links, highlights, onHighlightClick };
  // Compact plain rendering (Activity rows, quotes, delete dialogs)
  if (!links) return renderMarkdownLine(text.replace(/```[\s\S]*?```/g, (cb) => cb.replace(/```/g, '').trim()), opts, 'c');

  // Split out fenced code blocks ```...```
  const chunks = text.split(/(```[\s\S]*?```)/g);
  const nodes = [];
  chunks.forEach((chunk, ci) => {
    if (!chunk) return;
    if (chunk.startsWith('```') && chunk.endsWith('```') && chunk.length >= 6) {
      const code = chunk.slice(3, -3).replace(/^[a-z0-9_-]+\n/i, '').replace(/^\n/, '').replace(/\n$/, '');
      nodes.push(<pre key={`pre-${ci}`} className="md-pre"><code>{code}</code></pre>);
      return;
    }
    const lines = chunk.split('\n');
    let li = 0;
    while (li < lines.length) {
      const line = lines[li];
      if (/^>\s?/.test(line)) {
        const qLines = [];
        while (li < lines.length && /^>\s?/.test(lines[li])) { qLines.push(lines[li].replace(/^>\s?/, '')); li++; }
        nodes.push(<blockquote key={`bq-${ci}-${li}`} className="md-bq">{qLines.map((ql, qi) => <div key={qi}>{renderMarkdownLine(ql, opts, `bq-${ci}-${li}-${qi}`)}</div>)}</blockquote>);
        continue;
      }
      if (/^[-*]\s+/.test(line)) {
        const items = [];
        while (li < lines.length && /^[-*]\s+/.test(lines[li])) { items.push(lines[li].replace(/^[-*]\s+/, '')); li++; }
        nodes.push(<ul key={`ul-${ci}-${li}`} className="md-ul">{items.map((it, ii) => <li key={ii}>{renderMarkdownLine(it, opts, `ul-${ci}-${li}-${ii}`)}</li>)}</ul>);
        continue;
      }
      if (/^\d+\.\s+/.test(line)) {
        const items = [];
        while (li < lines.length && /^\d+\.\s+/.test(lines[li])) { items.push(lines[li].replace(/^\d+\.\s+/, '')); li++; }
        nodes.push(<ol key={`ol-${ci}-${li}`} className="md-ol">{items.map((it, ii) => <li key={ii}>{renderMarkdownLine(it, opts, `ol-${ci}-${li}-${ii}`)}</li>)}</ol>);
        continue;
      }
      if (line === '' && (li === 0 || li === lines.length - 1)) { li++; continue; }
      nodes.push(<span key={`ln-${ci}-${li}`}>{renderMarkdownLine(line, opts, `ln-${ci}-${li}`)}{li < lines.length - 1 && !/^([>*\-]|\d+\.)\s/.test(lines[li + 1]) && <br />}</span>);
      li++;
    }
  });
  return nodes;
}
export const linksIn = (x) => x.match(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]’']/g) || [];

// ── a dialog that closes on Escape or a tap outside ──
export function Dialog({ className, onClose, children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); if (d.classList.contains('ask')) d.focus(); /* so a key pressed while typing can't answer it */ return () => d.close(); }, []);
  return <dialog ref={ref} tabIndex={-1} className={className} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }} {...rest}>{children}</dialog>;
}

// closes a small menu when the person clicks elsewhere or presses Escape
export function useAway(open, close) {
  const ref = useRef(null);
  const fn = useRef(close); fn.current = close;
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (!ref.current?.contains(e.target)) fn.current(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fn.current(); } };
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key, true); };
  }, [open]);
  return ref;
}
export function useMedia(q) {
  const [on, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener('change', f); f(); return () => m.removeEventListener('change', f); }, [q]);
  return on;
}
export const PHONE = '(max-width:760px)', NARROW = '(max-width:1180px)';
export const is = (q) => matchMedia(q).matches;

// a private file, once its link is ready
export function useLink(path) {
  const s = useStore();
  const [url, set] = useState(null);
  useEffect(() => { let on = true; set(null); if (path) s.api.link(path).then((u) => on && set(u), () => {}); return () => { on = false; }; }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return path ? url : null;
}

export const SERVICES = [
  ['Brand & Design', ['Brand Strategy', 'Verbal Identity', 'Visual Identity', 'Campaign & Collateral']],
  ['Studio', ['Brand films & commercials', 'Always-on content', 'Photography', 'Motion & animation', 'Digital designs', 'Podcasts & long-form', 'Behind the scenes']],
  ['Marketing', ['Chorus', 'VAN', 'Dialect', 'Cosign', 'Landmark', 'Experiential']]];
export const ROLES = ['Account lead', 'Producer', 'Strategist', 'Copywriter', 'Designer', 'Photographer', 'Video editor', 'Community manager'];
export const EMOJI = ['👍', '🔥', '❤️', '😂', '🙌', '🎉', '👀', '✅', '🙏', '👏', '😍', '💯', '😅', '🤔', '😮', '😢', '💪', '🫡', '🤝', '👌', '⚡', '🚀', '📌', '⏰', '📸', '🎬', '🎤', '🎨', '☕', '🍛', '🏆', '❌'];
