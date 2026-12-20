// Small shared pieces: icons, pictures, names, times and words.
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';

const RAW = import.meta.glob('./icons/*.svg', { query: '?raw', import: 'default', eager: true });
const ICONS = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k.split('/').pop().replace('.svg', ''), v.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '')]));
export const Icon = ({ n, className, label }) => (
  <svg viewBox="0 0 256 256" fill="currentColor" className={className} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} dangerouslySetInnerHTML={{ __html: ICONS[n] }} />
);
export const Steps = () => (
  <svg viewBox="0 0 150 120" aria-hidden="true"><path fill="#F75115" d="M0 90h40v30H0z" /><path fill="#FDC319" d="M40 60h40v30H40z" /><path fill="#07A11C" d="M80 30h46v30H80z" /><path fill="#12D1EB" d="M126 0h24v30h-24z" /></svg>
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
const COLORS = [['#F75115', '#171715'], ['#035BE0', '#fff'], ['#FDC319', '#171715'], ['#94310D', '#fff'], ['#925CF8', '#171715'], ['#12D1EB', '#171715'], ['#45433F', '#fff'], ['#CFCBC0', '#171715']];
export const colors = (p) => COLORS[((p?.n || 1) - 1) % COLORS.length];
const letters = (name) => name.trim().split(/\s+/).map((w) => w[0] || '').slice(0, 2).join('').toUpperCase();
export const dot = (p) => (p.back && p.back !== 'Not today' && p.status !== 'off' ? 'busy' : { in: 'in', busy: 'busy', brk: 'busy', off: 'off' }[p.status]);
export function statusText(p) {
  if (!p.active) return 'No longer in the workspace';
  if (p.leave) return `On leave until ${longDay(atNoon(p.leave)).split(',').pop().trim().replace(/^\w+day /, '')}`;
  if (p.back) return p.back === 'Not today' ? 'Not back today' : `Back by ${p.back}`;
  if (p.status === 'busy') return 'In a meeting';
  if (p.status === 'brk') return 'On a break';
  if (p.status === 'in') return `${p.site ? 'On site' : 'In'} since ${clock(p.day || p.since)}`;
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

// ── message text: tags, links and @all ──
const TOKENS = /@\[([^\]\s]+)\]|(^|\s)(@all)\b|(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]’'])/g;
export function Rich({ x, links = true }) {
  const s = useStore();
  const out = [];
  let at = 0, i = 0;
  for (const m of x.matchAll(TOKENS)) {
    const from = m.index + (m[2]?.length || 0);
    if (from > at) out.push(x.slice(at, from));
    if (m[1]) { const p = s.person(m[1]); out.push(<span key={i} className={cx('tag', m[1] === s.me && 'mine')}>@{p.name}</span>); }
    else if (m[3]) out.push(<span key={i} className="tag mine">@all</span>);
    else out.push(links ? <a key={i} href={m[4]} target="_blank" rel="noopener noreferrer">{m[4].replace(/^https?:\/\/(www\.)?/, '')}</a> : m[4]);
    at = m.index + m[0].length; i++;
  }
  if (at < x.length) out.push(x.slice(at));
  return out;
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
