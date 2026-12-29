// The message box: rich formatting, slash commands (/task, /poll, /holler, /remind, /doc),
// @tags & reminders, quote-reply, schedule send, files, links, emoji, voice notes, urgent.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, EMOJI, Icon, Rich, addDays, cx, iso, list, resting, secs, some, useAway, useStore } from './kit.jsx';
import { KIND_ICON, MAX_MB, about, add, googlePreviewUrl, linkCard, record } from './files.js';
import { MessageRemindPanel, buildCalendarMonth, formatRemindShort, formatTime12, remindWhoLabel, shortDate } from './TaskCells.jsx';
import { NewTaskDialog } from './Tasks.jsx';
import { ScheduleHollerModal } from './ScheduleHoller.jsx';

const PICK = [
  ['remind', 'bell', 'Set a reminder', 'Remind me or us at a chosen time'],
  ['poll', 'chart-bar', 'Create a poll', 'Quick team vote right in this chat'],
  ['image/*,video/*', 'image', 'Photos and videos', 'Choose as many as you like'],
  ['audio/*', 'music-notes', 'Audio', 'Music, interviews, voice recordings'],
  ['', 'file-text', 'Documents', 'PDF, Word, Excel and any other file'],
  ['link', 'google-drive-logo', 'Google Drive or a link', 'Share a Doc, Sheet, folder or web page'],
  ['camera', 'camera', 'Take a photo', 'Opens your camera'],
];

const SLASH_CMDS = [
  { id: 'task', ic: 'check-square', title: '/task', desc: 'Create & assign a task linked to this chat' },
  { id: 'poll', ic: 'chart-bar', title: '/poll', desc: 'Start a live team poll with instant bars' },
  { id: 'holler', ic: 'headphones', title: '/holler', desc: 'Start a Holler or schedule one ahead' },
  { id: 'remind', ic: 'bell', title: '/remind', desc: 'Attach a reminder to this message' },
  { id: 'doc', ic: 'file-text', title: '/doc', desc: 'Link a Playbook or Project doc here' },
];

const SCHED_SLOTS = [];
for (let h = 7; h <= 22; h++) for (const m of [0, 30]) SCHED_SLOTS.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);

function nextWeekdayMonday(baseYmd) {
  const d = new Date(`${baseYmd}T12:00:00Z`);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const delta = dow === 0 ? 1 : 8 - dow;
  return addDays(baseYmd, delta);
}

// who hears about a message, in words
function Reach({ g, text, urgent, thread }) {
  const s = useStore();
  const others = g.who.filter((x) => x.e !== s.me).map((x) => s.person(x.e));
  const out = (a) => a.filter(resting).map((p) => p.name.split(' ')[0]);
  const mail = (a) => { const o = out(a); return o.length ? ` ${some(o)} ${o.length > 1 ? 'are out, so they get' : 'is out, so gets'} an email after 30 minutes.` : ''; };
  const tagged = others.filter((p) => text.includes(`@${p.name}`));
  const all = /(^|\s)@all\b/.test(text), n = others.length;
  if (g.kind === 'dm') return <>Goes to <strong>{s.first(others[0]?.e || s.me)}</strong>.{mail(others)}</>;
  if (urgent || all) return <>Alerts <strong>{n > 1 ? `all ${n} people` : '1 person'}</strong> right away{urgent ? ', marked urgent' : ''}.</>;
  if (thread) return <>Goes to the people in this thread{tagged.length ? <> and <strong>{list(tagged.map((p) => p.name.split(' ')[0]))}</strong></> : ''}.</>;
  return <>Alerts <strong>{n} {n === 1 ? 'person' : 'people'}</strong>.{mail(others)}</>;
}

export function EmojiPop({ onPick, onClose, className }) {
  const ref = useAway(true, onClose);
  return <div ref={ref} className={cx('pop emo', className)} role="group" aria-label="Emoji">{EMOJI.map((e) => <button key={e} type="button" onClick={() => onPick(e)} aria-label={e}>{e}</button>)}</div>;
}

// Custom Schedule Send Popover (zero native date/time inputs)
function ScheduleSendPop({ onSchedule, onClose }) {
  const today = iso();
  const tomorrow = addDays(today, 1);
  const monday = nextWeekdayMonday(today);
  const [mode, setMode] = useState('presets'); // presets | custom
  const [date, setDate] = useState(tomorrow);
  const [time, setTime] = useState('09:00');
  const [ym, setYm] = useState(() => ({ y: Number(tomorrow.slice(0, 4)), m: Number(tomorrow.slice(5, 7)) - 1 }));
  const cal = useMemo(() => buildCalendarMonth(ym.y, ym.m), [ym.y, ym.m]);
  const shift = (delta) => setYm((p) => { const d = new Date(Date.UTC(p.y, p.m + delta, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const pickPreset = (isoStr, lbl) => { onSchedule(isoStr, lbl); onClose(); };
  const presets = [
    { label: 'In 2 hours', sub: formatRemindShort(new Date(Date.now() + 2 * 3600e3).toISOString()), at: new Date(Date.now() + 2 * 3600e3).toISOString() },
    { label: 'Tomorrow morning', sub: `${shortDate(tomorrow)}, 9:00 am`, at: new Date(`${tomorrow}T09:00:00+01:00`).toISOString() },
    { label: 'Next Monday', sub: `${shortDate(monday)}, 9:00 am`, at: new Date(`${monday}T09:00:00+01:00`).toISOString() },
  ];
  const submitCustom = () => {
    const dt = new Date(`${date}T${time}:00+01:00`);
    if (Number.isNaN(dt.getTime()) || dt.getTime() < Date.now() + 60e3) return;
    onSchedule(dt.toISOString(), `${shortDate(date)}, ${formatTime12(time)}`);
    onClose();
  };
  return (
    <div className="vsch-pop">
      <div className="vt-pop-head">Schedule send (WAT)</div>
      {mode === 'presets' ? (
        <>
          {presets.map((pr) => (
            <button key={pr.label} type="button" className="vt-pop-item vsch-pre" onClick={() => pickPreset(pr.at, pr.sub)}>
              <Icon n="clock" className="vt-at-ic" />
              <span>{pr.label}</span>
              <small className="num">{pr.sub}</small>
            </button>
          ))}
          <div className="vt-pop-div" />
          <button type="button" className="vt-pop-item" onClick={() => setMode('custom')}>
            <Icon n="calendar" className="vt-at-ic" />
            <span>Custom date &amp; time…</span>
            <Icon n="caret-right" className="vt-pop-ck" />
          </button>
        </>
      ) : (
        <div className="vsch-custom">
          <div className="vt-cal-head">
            <button type="button" className="vt-ic-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon n="caret-left" /></button>
            <strong>{cal.label}</strong>
            <button type="button" className="vt-ic-btn" aria-label="Next month" onClick={() => shift(1)}><Icon n="caret-right" /></button>
          </div>
          <div className="vt-cal-dow">{['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <span key={d}>{d}</span>)}</div>
          <div className="vt-cal-grid">
            {cal.cells.map((c) => (
              <button key={c.ymd} type="button" disabled={c.ymd < today} className={cx('vt-cal-day num', !c.cur && 'out', c.ymd === today && 'today', c.ymd === date && 'on')} onClick={() => setDate(c.ymd)}>{c.day}</button>
            ))}
          </div>
          <div className="vsch-times">
            {['08:00', '09:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00'].map((sl) => (
              <button key={sl} type="button" className={cx('vsch-t num', time === sl && 'on')} onClick={() => setTime(sl)}>{formatTime12(sl)}</button>
            ))}
          </div>
          <div className="vsch-acts">
            <button type="button" className="btn" onClick={() => setMode('presets')}>Back</button>
            <button type="button" className="btn orange" onClick={submitCustom}>Schedule · {shortDate(date)}, {formatTime12(time)}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Inline Poll Builder inside Composer
function PollBuilder({ onCancel, onSend }) {
  const [question, setQuestion] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const clean = opts.map((x) => x.trim()).filter(Boolean);
  const ok = question.trim().length > 0 && clean.length >= 2;
  return (
    <div className="vp-poll-build" role="group" aria-label="Create a poll">
      <div className="vp-pb-head">
        <span><Icon n="chart-bar" /> Create a poll</span>
        <button type="button" className="x" aria-label="Cancel poll" onClick={onCancel}><Icon n="x" /></button>
      </div>
      <input className="inp" autoFocus maxLength={240} placeholder="Ask a question…" value={question} onChange={(e) => setQuestion(e.target.value)} />
      <div className="vp-pb-opts">
        {opts.map((o, i) => (
          <div key={i} className="vp-pb-opt">
            <input className="inp" maxLength={120} placeholder={`Option ${i + 1}`} value={o} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} />
            {opts.length > 2 && <button type="button" className="vt-ic-btn" aria-label="Remove option" onClick={() => setOpts(opts.filter((_, j) => j !== i))}><Icon n="x" /></button>}
          </div>
        ))}
      </div>
      <div className="vp-pb-foot">
        {opts.length < 6 && <button type="button" className="btn" onClick={() => setOpts([...opts, ''])}><Icon n="plus" /> Add option</button>}
        <label className="vp-pb-chk"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> Allow multiple</label>
        <div className="vp-pb-sp" />
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn orange" disabled={!ok} onClick={() => onSend({ question: question.trim(), options: clean, multi })}>Send poll</button>
      </div>
    </div>
  );
}

// Inline Doc Picker for /doc command
function DocPicker({ g, onPick, onClose }) {
  const s = useStore();
  const [q, setQ] = useState('');
  const ref = useAway(true, onClose);
  const pages = (s.pages || []).filter((p) => !p.archived && p.kind !== 'db' && (!q.trim() || (p.title || '').toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 8);
  return (
    <div ref={ref} className="pop v-doc-pop" role="listbox" aria-label="Link a document">
      <input className="inp" autoFocus placeholder="Search Playbook & Docs…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="v-doc-list">
        {pages.map((p) => (
          <button key={p.id} type="button" className="vt-pop-item" onClick={() => onPick(p)}>
            <Icon n="file-text" />
            <span className="trunc">{p.title || 'Untitled'}</span>
            <small className="trunc">{p.group_id && s.groups[p.group_id] ? s.groups[p.group_id].name : p.scope}</small>
          </button>
        ))}
        {!pages.length && <p className="v-at-empty">No docs match “{q}”</p>}
      </div>
    </div>
  );
}

export default function Composer({ g, parent = null, label, onSent, focus, replyTo = null, onClearReply }) {
  const s = useStore();
  const key = parent || g.id;
  const box = (s.drafts[key] ||= { text: '', files: [], reminders: [] });
  if (!Array.isArray(box.reminders)) box.reminders = [];
  const [, redraw] = useReducer((x) => x + 1, 0);
  const alive = useRef(true);
  const changed = () => alive.current && redraw();
  const ta = useRef(null), form = useRef(null);
  const [urgent, setUrgent] = useState(false);
  const [fmtOpen, setFmtOpen] = useState(false);
  const [menu, setMenu] = useState(null); // add | emoji | remind | doc
  const [schedOpen, setSchedOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [hollerOpen, setHollerOpen] = useState(false);
  const [link, setLink] = useState(null);
  const linkReq = useRef(0);
  const [bad, setBad] = useState('');
  const WAVE_BARS = 44;
  const [rec, setRec] = useState(null);
  const [recPaused, setRecPaused] = useState(false);
  const [recSending, setRecSending] = useState(false);
  const [recWave, setRecWave] = useState(() => Array(WAVE_BARS).fill(0.08));
  const [recPeak, setRecPeak] = useState(0);
  const stop = useRef(null);
  const [at, setAt] = useState(null); // {q, i, custom}
  const [slash, setSlash] = useState(null); // {q, i}

  useEffect(() => { alive.current = true; return () => { alive.current = false; stop.current?.(false); }; }, []);
  useLayoutEffect(() => { const t = ta.current; if (!t) return; t.style.height = 'auto'; t.style.height = `${Math.min(260, t.scrollHeight)}px`; }, [box.text, !!rec]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if ((focus || replyTo) && matchMedia('(hover:hover)').matches) ta.current?.focus({ preventScroll: true }); }, [focus, replyTo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = box.files.filter((x) => !x.done), failed = box.files.some((x) => x.failed);
  const ready = (box.text.trim() || box.files.length) && !busy.length && !rec;

  const write = (v) => { box.text = v; redraw(); };
  const members = g.who.map((x) => s.person(x.e)).filter((p) => p.active);
  const people = members.filter((p) => p.e !== s.me);
  const ql = (at?.q || '').toLowerCase();
  const today = iso();
  const quickDates = at ? [
    { kind: 'remind', id: '2h', title: 'Remind in 2 hours', sub: formatRemindShort(new Date(Date.now() + 120 * 60e3).toISOString()), remind_at: new Date(Date.now() + 120 * 60e3).toISOString(), kw: 'remind today later 2h hours time' },
    { kind: 'remind', id: 'tom', title: 'Remind tomorrow', sub: 'Tomorrow, 9:00 am', remind_at: new Date(`${addDays(today, 1)}T09:00:00+01:00`).toISOString(), kw: 'remind tomorrow morning date time' },
    { kind: 'custom', id: 'pick', title: 'Remind · Pick date, time & who…', sub: 'Just me or Remind us', kw: 'remind date time calendar schedule us me' },
  ].filter((d) => !ql || d.kw.includes(ql) || d.title.toLowerCase().includes(ql)) : [];
  const matchedPeople = at
    ? [...people.filter((p) => !ql || p.name.toLowerCase().includes(ql)), ...(g.kind !== 'dm' && 'all'.startsWith(ql) ? ['all'] : [])].slice(0, 6)
    : [];
  const options = at ? [...quickDates, ...matchedPeople.map((p) => (p === 'all' ? { kind: 'all', id: 'all' } : { kind: 'person', id: p.e, p }))] : [];
  const slashOpts = slash ? SLASH_CMDS.filter((c) => !slash.q || c.id.includes(slash.q.toLowerCase()) || c.desc.toLowerCase().includes(slash.q.toLowerCase())) : [];

  const look = () => {
    const t = ta.current;
    if (!t) return;
    const before = t.value.slice(0, t.selectionStart);
    const mAt = before.match(/(?:^|\s)@([\p{L}\p{M}0-9 '’-]{0,30})$/u);
    if (mAt) {
      setSlash(null);
      setAt((was) => ({ q: mAt[1], i: was?.q === mAt[1] ? was.i : 0, custom: false }));
      return;
    }
    setAt(null);
    const mSl = before.match(/(?:^|\n)\/([a-z0-9]{0,16})$/i);
    setSlash((was) => (mSl ? { q: mSl[1], i: was?.q === mSl[1] ? was.i : 0 } : null));
  };
  const insert = (text, cut = 0) => {
    const t = ta.current, a = t?.selectionStart ?? box.text.length, b = t?.selectionEnd ?? a;
    const head = box.text.slice(0, Math.max(0, a - cut)) + text;
    write(head + box.text.slice(b));
    requestAnimationFrame(() => { t?.focus(); t?.setSelectionRange(head.length, head.length); });
  };
  const wrapSel = (pre, post = pre, placeholder = '') => {
    const t = ta.current;
    if (!t) return;
    const a = t.selectionStart ?? box.text.length, b = t.selectionEnd ?? a;
    const sel = box.text.slice(a, b) || placeholder;
    const next = box.text.slice(0, a) + pre + sel + post + box.text.slice(b);
    write(next);
    requestAnimationFrame(() => {
      t.focus();
      t.setSelectionRange(a + pre.length, a + pre.length + sel.length);
    });
  };
  const prefixLines = (prefix) => {
    const t = ta.current;
    if (!t) return;
    const a = t.selectionStart ?? box.text.length, b = t.selectionEnd ?? a;
    const lineStart = box.text.lastIndexOf('\n', a - 1) + 1;
    const lineEndIdx = box.text.indexOf('\n', b);
    const lineEnd = lineEndIdx < 0 ? box.text.length : lineEndIdx;
    const block = box.text.slice(lineStart, lineEnd);
    const nextBlock = block.split('\n').map((l, i) => (prefix === '1. ' ? `${i + 1}. ${l.replace(/^\d+\.\s+/, '')}` : `${prefix}${l}`)).join('\n');
    write(box.text.slice(0, lineStart) + nextBlock + box.text.slice(lineEnd));
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(lineStart + nextBlock.length, lineStart + nextBlock.length); });
  };
  const addPendingReminder = ({ remind_at, label: rl, recipients, note }) => {
    box.reminders.push({
      id: crypto.randomUUID(),
      remind_at,
      label: rl || formatRemindShort(remind_at),
      recipients: Array.isArray(recipients) && recipients.length ? recipients : [s.me],
      note: note || '',
    });
    redraw();
  };
  const pickAtOption = (opt) => {
    if (!opt) return;
    if (opt.kind === 'person') { insert(`@${opt.p.name} `, (at?.q?.length || 0) + 1); setAt(null); }
    else if (opt.kind === 'all') { insert('@all ', (at?.q?.length || 0) + 1); setAt(null); }
    else if (opt.kind === 'remind') { addPendingReminder({ remind_at: opt.remind_at, label: opt.sub, recipients: [s.me], note: '' }); insert('', (at?.q?.length || 0) + 1); setAt(null); }
    else if (opt.kind === 'custom') setAt((cur) => (cur ? { ...cur, custom: true } : { q: '', i: 0, custom: true }));
  };
  const runSlash = (id, clearSlash = true) => {
    if (clearSlash && slash) insert('', (slash.q?.length || 0) + 1);
    setSlash(null); setMenu(null);
    if (id === 'poll') setPollOpen(true);
    else if (id === 'task') setTaskOpen(true);
    else if (id === 'holler') setHollerOpen(true);
    else if (id === 'remind') setMenu('remind');
    else if (id === 'doc') setMenu('doc');
  };
  const pickCustomAtReminder = (payload) => {
    addPendingReminder(payload);
    if (at) insert('', (at.q?.length || 0) + 1);
    setAt(null); setMenu(null); ta.current?.focus();
  };

  const take = (files) => {
    const big = files.filter((f) => f.size > MAX_MB * 1048576), ok = files.filter((f) => f.size && f.size <= MAX_MB * 1048576);
    const room = 20 - box.files.length;
    ok.slice(0, room).forEach((f) => box.files.push(add(s.api, g.id, f, null, changed)));
    setBad(big.length ? `${big.length > 1 ? `${big.length} files are` : `“${big[0].name}” is`} over ${MAX_MB} MB. Share ${big.length > 1 ? 'them' : 'it'} from Google Drive instead.` : ok.length > room ? 'Up to 20 files in one message.' : '');
    redraw(); ta.current?.focus();
  };
  const choose = (kind) => {
    setMenu(null);
    if (kind === 'remind') { setAt(null); setMenu('remind'); return; }
    if (kind === 'poll') { setPollOpen(true); return; }
    if (kind === 'link') { setLink({ url: '', name: '', rename: false, loading: false, meta: null, err: '' }); return; }
    const i = document.createElement('input'); i.type = 'file'; i.accept = kind === 'camera' ? 'image/*' : kind;
    if (kind === 'camera') i.capture = 'environment'; else i.multiple = true;
    i.onchange = () => take([...i.files]); i.click();
  };
  useEffect(() => {
    if (!link) return undefined;
    const raw = link.url.trim();
    const base = linkCard(raw);
    if (!base) { setLink((cur) => (cur && (cur.loading || cur.meta) ? { ...cur, loading: false, meta: null } : cur)); return undefined; }
    const id = ++linkReq.current;
    const t = setTimeout(() => {
      setLink((cur) => (cur && cur.url.trim() === raw ? { ...cur, loading: true } : cur));
      s.api.preview?.(raw).then((meta) => {
        if (!alive.current || linkReq.current !== id) return;
        setLink((cur) => (cur && cur.url.trim() === raw ? { ...cur, loading: false, meta: meta || null, ...(meta?.private && !cur.name ? { rename: true } : {}) } : cur));
      }).catch(() => {
        if (!alive.current || linkReq.current !== id) return;
        setLink((cur) => (cur && cur.url.trim() === raw ? { ...cur, loading: false, meta: null } : cur));
      });
    }, 220);
    return () => clearTimeout(t);
  }, [link?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const addLink = () => {
    const c = linkCard(link.url, link.name, link.meta);
    if (!c) { setLink({ ...link, err: 'Paste the full link, starting with https://' }); return; }
    box.files.push({ id: crypto.randomUUID(), done: true, part: 1, file: c, drop() {} }); setLink(null); ta.current?.focus();
  };
  const attachGoogleLink = (raw) => {
    const base = linkCard(raw);
    if (!base || box.files.length >= 20) return;
    const item = { id: crypto.randomUUID(), done: false, part: 0.5, fetching: true, file: base, drop() { this.gone = true; } };
    box.files.push(item); changed();
    Promise.resolve(s.api.preview?.(raw)).catch(() => null).then((meta) => {
      if (item.gone) return;
      item.file = linkCard(raw, '', meta) || base; item.done = true; item.part = 1; item.fetching = false; changed();
    });
  };
  const resetRecUi = () => {
    setRec(null);
    setRecPaused(false);
    setRecSending(false);
    setRecWave(Array(WAVE_BARS).fill(0.08));
    setRecPeak(0);
  };
  const voice = async () => {
    try {
      setRec(0);
      setRecPaused(false);
      setRecSending(false);
      setRecWave(Array(WAVE_BARS).fill(0.08));
      setRecPeak(0);
      const end = await record(
        (t) => alive.current && setRec(t),
        (lvl) => {
          if (!alive.current) return;
          setRecPeak(lvl);
          setRecWave((prev) => [...prev.slice(1), lvl]);
        },
      );
      if (!alive.current) { end(false); return; }
      stop.current = end;
    } catch { resetRecUi(); s.say('Your microphone is blocked or not connected. Allow it in your browser, then try again.'); }
  };
  const togglePauseVoice = () => {
    const end = stop.current;
    if (!end?.canPause || recSending) return;
    if (recPaused) {
      if (end.resume()) setRecPaused(false);
    } else if (end.pause()) {
      setRecPaused(true);
      setRecPeak(0);
    }
  };
  const endVoice = async (keep, sendNow = false) => {
    const end = stop.current; if (!end) return; stop.current = null;
    if (keep && sendNow) setRecSending(true);
    const v = await end(keep); if (!alive.current) return;
    if (!keep || !v) { resetRecUi(); return; }
    const item = add(s.api, g.id, v.file, v.extra, changed);
    if (!sendNow) {
      box.files.push(item);
      resetRecUi();
      redraw();
      return;
    }
    await item.ready;
    if (!alive.current) return;
    if (!item.done || item.failed) {
      box.files.push(item);
      resetRecUi();
      redraw();
      s.say('Voice note attached — finish uploading before sending.');
      return;
    }
    const files = [...box.files.map((x) => x.file), item.file];
    const text = box.text;
    const pendingRems = [...box.reminders];
    const rTo = replyTo;
    s.drafts[key] = { text: '', files: [], reminders: [] };
    setUrgent(false); setBad(''); setAt(null); setSlash(null); setMenu(null);
    onClearReply?.();
    resetRecUi();
    redraw(); onSent?.(); ta.current?.focus();
    const saved = await s.send(g, text, { parent, files, urgent, replyTo: rTo });
    if (saved?.id && pendingRems.length) {
      for (const r of pendingRems) await s.remindMessage(saved.id, r.remind_at, r.recipients, r.label, r.note);
      s.say(pendingRems.length === 1 ? `Reminder set · ${pendingRems[0].label}` : `${pendingRems.length} reminders set`);
    }
  };
  const send = async (e) => {
    e?.preventDefault();
    if (busy.length && !failed) s.say('Your files are still uploading');
    if (!ready) return;
    const files = box.files.map((x) => x.file), text = box.text;
    const pendingRems = [...box.reminders];
    const rTo = replyTo;
    s.drafts[key] = { text: '', files: [], reminders: [] }; setUrgent(false); setBad(''); setAt(null); setSlash(null); setMenu(null);
    onClearReply?.();
    redraw(); onSent?.(); ta.current?.focus();
    const saved = await s.send(g, text, { parent, files, urgent, replyTo: rTo });
    if (saved?.id && pendingRems.length) {
      for (const r of pendingRems) await s.remindMessage(saved.id, r.remind_at, r.recipients, r.label, r.note);
      s.say(pendingRems.length === 1 ? `Reminder set · ${pendingRems[0].label}` : `${pendingRems.length} reminders set`);
    }
  };
  const sendPoll = async (poll) => {
    setPollOpen(false);
    const saved = await s.send(g, box.text.trim(), { parent, replyTo, poll });
    if (saved?.id) {
      s.drafts[key] = { text: '', files: [], reminders: [] };
      onClearReply?.();
      redraw(); onSent?.();
    }
  };
  const scheduleSend = async (sendAtIso, lbl) => {
    if (!ready) { s.say('Write a message first'); return; }
    const files = box.files.map((x) => x.file), text = box.text;
    const rTo = replyTo;
    const out = await s.scheduleMessage(g, text, sendAtIso, { parent, replyTo: rTo, files, urgent });
    if (out) {
      s.drafts[key] = { text: '', files: [], reminders: [] };
      setUrgent(false); setBad(''); setAt(null); setSlash(null); setMenu(null);
      onClearReply?.();
      redraw();
      s.say(`Scheduled for ${lbl}`);
    }
  };
  const keys = (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); wrapSel('**', '**', 'bold'); return; }
      if (k === 'i') { e.preventDefault(); wrapSel('*', '*', 'italic'); return; }
      if (k === 'e') { e.preventDefault(); wrapSel('`', '`', 'code'); return; }
      if (e.shiftKey && k === 'x') { e.preventDefault(); wrapSel('~~', '~~', 'strike'); return; }
    }
    if (slash && slashOpts.length) {
      const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); setSlash({ ...slash, i: (slash.i + d + slashOpts.length) % slashOpts.length }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); runSlash(slashOpts[Math.min(slash.i, slashOpts.length - 1)].id); return; }
      if (e.key === 'Escape') { e.stopPropagation(); setSlash(null); return; }
    }
    if (at && !at.custom && options.length) {
      const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); setAt({ ...at, i: (at.i + d + options.length) % options.length }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickAtOption(options[Math.min(at.i, options.length - 1)]); return; }
      if (e.key === 'Escape') { e.stopPropagation(); setAt(null); return; }
    }
    if (at?.custom && e.key === 'Escape') { e.stopPropagation(); setAt(null); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(hover:hover)').matches) send(e);
  };
  useEffect(() => {
    if (parent) return undefined;
    const main = form.current?.closest('.main');
    if (!main) return undefined;
    const on = (e) => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); main.classList.toggle('drop', e.type === 'dragover'); if (e.type === 'drop') take([...e.dataTransfer.files]); };
    ['dragover', 'drop', 'dragleave'].forEach((t) => main.addEventListener(t, on));
    return () => { main.classList.remove('drop'); ['dragover', 'drop', 'dragleave'].forEach((t) => main.removeEventListener(t, on)); };
  }, [g.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const menuRef = useAway(menu === 'add' || menu === 'remind', () => setMenu(null));
  const atPopRef = useAway(!!at, () => setAt(null));
  const slashRef = useAway(!!slash, () => setSlash(null));

  const barRef = useRef(null);
  const onBarKeyDown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const btns = [...(barRef.current?.querySelectorAll('button:not(:disabled)') || [])];
    const idx = btns.indexOf(document.activeElement);
    if (idx < 0 || !btns.length) return;
    e.preventDefault();
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % btns.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + btns.length) % btns.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = btns.length - 1;
    btns.forEach((b, i) => { b.tabIndex = i === next ? 0 : -1; });
    btns[next]?.focus();
  };
  const pct = busy.length ? Math.round(busy.reduce((t, x) => t + x.part, 0) / busy.length * 100) : 0;
  const activeTags = box.text.includes('@')
    ? [
      ...(g.kind !== 'dm' && /(^|\s)@all\b/.test(box.text) ? [{ e: 'all', name: 'all' }] : []),
      ...members.filter((p) => p?.name && new RegExp(`@${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'u').test(box.text)),
    ]
    : [];
  const isTagging = !!at || activeTags.length > 0;
  const mySched = (s.scheduledMessages || []).filter((x) => x.g === g.id && (parent ? x.p === parent : !x.p));

  return (
    <>
      {mySched.length > 0 && (
        <div className="vsch-strip" role="status" aria-label="Scheduled messages">
          {mySched.slice(0, 3).map((sm) => (
            <div key={sm.id} className="vsch-item">
              <Icon n="clock" />
              <span className="trunc"><strong>{formatRemindShort(sm.send_at)}</strong> · {s.decode(sm.x) || `${sm.files?.length || 1} file`}</span>
              <button type="button" className="vsch-act" onClick={() => s.sendScheduledNow(sm.id)}>Send now</button>
              <button type="button" className="vsch-act del" onClick={() => s.cancelScheduledMessage(sm.id)}>Cancel</button>
            </div>
          ))}
        </div>
      )}
      <form ref={form} className={cx('comp', urgent && 'urg', rec !== null && 'rec', isTagging && 'is-tagging')} onSubmit={send}>
        {replyTo && (
          <div className="vrep-bar">
            <Icon n="arrow-bend-up-left" />
            <div className="trunc">
              <strong>Replying to {s.first(replyTo.u)}</strong>
              <span className="trunc">{replyTo.x ? <Rich x={replyTo.x} links={false} /> : `${replyTo.files?.length || 1} file`}</span>
            </div>
            <button type="button" className="vt-ic-btn" aria-label="Cancel reply" onClick={onClearReply}><Icon n="x" /></button>
          </div>
        )}
        {fmtOpen && (
          <div className="vfmt-bar" role="toolbar" aria-label="Text formatting">
            <button type="button" title="Bold (Ctrl+B)" onClick={() => wrapSel('**', '**', 'bold')}><strong>B</strong></button>
            <button type="button" title="Italic (Ctrl+I)" onClick={() => wrapSel('*', '*', 'italic')}><em>I</em></button>
            <button type="button" title="Strikethrough (Ctrl+Shift+X)" onClick={() => wrapSel('~~', '~~', 'strike')}><del>S</del></button>
            <span className="vfmt-sep" />
            <button type="button" title="Inline code (Ctrl+E)" onClick={() => wrapSel('`', '`', 'code')}><Icon n="code" /></button>
            <button type="button" title="Code block" onClick={() => wrapSel('```\n', '\n```', 'code block')}>{'{ }'}</button>
            <span className="vfmt-sep" />
            <button type="button" title="Quote" onClick={() => prefixLines('> ')}><Icon n="quotes" /></button>
            <button type="button" title="Bullet list" onClick={() => prefixLines('- ')}><Icon n="list-bullets" /></button>
            <button type="button" title="Numbered list" onClick={() => prefixLines('1. ')}><Icon n="list-numbers" /></button>
            <button type="button" title="Hyperlink" onClick={() => wrapSel('[', '](https://)', 'link text')}><Icon n="link" /></button>
          </div>
        )}
        {pollOpen && <PollBuilder onCancel={() => setPollOpen(false)} onSend={sendPoll} />}
        {slash && slashOpts.length > 0 && (
          <div ref={slashRef} className="pop v-slash-pop" role="listbox" aria-label="Slash commands">
            <div className="v-at-sec">Commands</div>
            {slashOpts.map((c, idx) => (
              <button key={c.id} type="button" role="option" aria-selected={idx === slash.i} className={cx('opt', idx === slash.i && 'cur')} onPointerDown={(e) => e.preventDefault()} onClick={() => runSlash(c.id)}>
                <Icon n={c.ic} className="v-sl-ic" />
                <strong>{c.title}</strong>
                <small className="trunc">{c.desc}</small>
              </button>
            ))}
          </div>
        )}
        {at && (
          <div ref={atPopRef} className={cx('pop ats v-at-pop', at.custom && 'is-cal')} role="listbox" aria-label="Mention someone or set a reminder">
            {at.custom ? (
              <MessageRemindPanel members={members} showNote={false} submitLabel="Attach reminder" onSubmit={pickCustomAtReminder} onCancel={() => setAt((cur) => (cur ? { ...cur, custom: false } : null))} />
            ) : options.length > 0 ? (
              <>
                {quickDates.length > 0 && (
                  <>
                    <div className="v-at-sec">Remind (Workspace &amp; email)</div>
                    {quickDates.map((d, i) => (
                      <button key={d.id} type="button" role="option" aria-selected={i === at.i} className={cx('opt', i === at.i && 'cur')} onPointerDown={(e) => e.preventDefault()} onClick={() => pickAtOption(d)}>
                        <Icon n="bell" className="v-at-bell" />
                        <span className="trunc">{d.title}</span>
                        <small className="trunc">{d.sub}</small>
                      </button>
                    ))}
                  </>
                )}
                {quickDates.length > 0 && matchedPeople.length > 0 && <div className="v-at-div" />}
                {matchedPeople.length > 0 && (
                  <>
                    <div className="v-at-sec">People</div>
                    {matchedPeople.map((p, pi) => {
                      const idx = quickDates.length + pi;
                      const opt = p === 'all' ? { kind: 'all', id: 'all' } : { kind: 'person', id: p.e, p };
                      return (
                        <button key={opt.id} type="button" role="option" aria-selected={idx === at.i} className={cx('opt', idx === at.i && 'cur')} onPointerDown={(e) => e.preventDefault()} onClick={() => pickAtOption(opt)}>
                          {p === 'all' ? <><strong style={{ fontWeight: 600 }}>@all</strong><small>Alerts everyone right away</small></> : <><Av p={p} /><span className="trunc">{p.name}</span><small className="trunc">{s.role(g, p.e)}</small></>}
                        </button>
                      );
                    })}
                  </>
                )}
              </>
            ) : <p className="v-at-empty">No person or reminder matches “@{at.q}”</p>}
          </div>
        )}
        {menu === 'add' && <div className="pop adds" ref={menuRef}>{PICK.map(([k, ic, t, d]) => <button key={t} type="button" className={cx('opt', k === 'camera' && 'cam')} onClick={() => choose(k)}><Icon n={ic} /><span>{t}<small>{d}</small></span></button>)}</div>}
        {menu === 'remind' && (
          <div className="pop v-mr-pop" ref={menuRef}>
            <MessageRemindPanel members={members} showNote={false} submitLabel="Attach reminder" onSubmit={pickCustomAtReminder} onCancel={() => setMenu(null)} />
          </div>
        )}
        {menu === 'doc' && <DocPicker g={g} onClose={() => setMenu(null)} onPick={(p) => { insert(`[${p.title || 'Untitled'}](/team?view=workspace&v=docs&pg=${p.id}) `); setMenu(null); }} />}
        {menu === 'emoji' && <EmojiPop className="emo-comp" onClose={() => setMenu(null)} onPick={(e) => { insert(e); setMenu(null); }} />}
        {box.reminders.length > 0 && (
          <div className="v-comp-rems">
            {box.reminders.map((r) => (
              <span key={r.id} className="v-comp-rem">
                <Icon n="bell" />
                <span>{remindWhoLabel(r.recipients, s)} · <b className="num">{r.label}</b></span>
                <button type="button" aria-label="Remove reminder" onClick={() => { box.reminders = box.reminders.filter((x) => x.id !== r.id); redraw(); }}><Icon n="x" /></button>
              </span>
            ))}
          </div>
        )}
        {(box.files.length > 0 || bad) && <div className="tray">
          {box.files.map((x) => (
            <div className="tf" key={x.id}>
              {x.file.kind === 'image' ? <img src={x.url} alt="" /> : x.file.kind === 'video' ? <video src={x.url} muted preload="metadata" /> : x.file.url && x.file.thumb ? <span className="ic"><img className="fc-th" src={x.file.thumb} alt="" /></span> : <span className="ic"><Icon n={KIND_ICON[x.file.kind]} /></span>}
              <span className="ft"><strong className="trunc">{x.fetching ? 'Loading file name…' : x.file.name}</strong><small className={cx('trunc', x.failed && 'fail')}>{x.fetching ? x.file.ext : x.failed ? 'Didn’t upload' : x.done ? about(x.file) : `Uploading, ${Math.round(x.part * 100)}%`}</small></span>
              {x.failed && <button type="button" className="again" onClick={x.retry}>Try again</button>}
              <button type="button" aria-label={`Remove ${x.file.name}`} onClick={() => { x.drop(); box.files = box.files.filter((y) => y !== x); redraw(); }}><Icon n="x" /></button>
            </div>))}
          {bad && <p className="err" role="alert">{bad}</p>}
        </div>}
        {link && (() => {
          const card = linkCard(link.url, link.name, link.meta);
          return (
            <div className="lnk">
              <label className="sl">Paste a Google Drive, Docs, Sheets, Slides or web link<input className="inp" autoFocus inputMode="url" autoComplete="off" placeholder="https://docs.google.com/…" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value, err: '', meta: null })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } else if (e.key === 'Escape') { e.stopPropagation(); setLink(null); } }} /></label>
              {card && (
                <div className="lnk-prev">
                  <span className="ic">{card.thumb ? <img className="fc-th" src={card.thumb} alt="" /> : <Icon n={KIND_ICON[card.kind] || 'link'} />}</span>
                  <div className="ft">
                    <strong className="trunc">{link.loading ? 'Loading file name…' : card.name}</strong>
                    <small className="trunc">{link.loading ? `Fetching preview from ${card.ext}` : link.meta?.private ? `${card.ext} · Private file (enter a name below if you like)` : card.embed ? `${card.ext} · Preview ready` : card.ext}</small>
                  </div>
                  {!link.loading && <button type="button" className="lnk-ren" onClick={() => setLink((cur) => ({ ...cur, rename: !cur.rename, name: cur.name || cur.meta?.title || '' }))}>{link.rename ? 'Hide name' : 'Rename'}</button>}
                </div>
              )}
              {link.rename && (
                <label className="sl">Optional custom name<input className="inp" autoComplete="off" maxLength={80} placeholder={card?.ext || 'File name'} value={link.name} onChange={(e) => setLink({ ...link, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} /></label>
              )}
              {link.err && <p className="err" role="alert">{link.err}</p>}
              <p className="hint">We load the file name and preview automatically. For Google files, check that your team has access in Google.</p>
              <div className="lb"><button type="button" className="btn" onClick={() => setLink(null)}>Cancel</button><button type="button" className="btn dark" disabled={!card || link.loading} onClick={addLink}>{link.loading ? 'Loading…' : 'Add link'}</button></div>
            </div>
          );
        })()}
        {activeTags.length > 0 && (
          <div className="v-tagging-bar" aria-label="Active tags in message">
            <span>Tagging</span>
            {activeTags.map((p) => <span key={p.e} className="v-tagging-pill">@{p.name}</span>)}
          </div>
        )}
        <textarea ref={ta} data-has-at="1" rows={1} placeholder={`${label}  ·  Type / for commands`} aria-label={label} value={box.text} maxLength={7000} enterKeyHint="send"
          onChange={(e) => { write(e.target.value); look(); if (e.target.value.trim()) s.sendTyping(g.id); }} onClick={look} onKeyDown={keys}
          onPaste={(e) => {
            const f = [...e.clipboardData.files];
            if (f.length) { e.preventDefault(); take(f); return; }
            const pasted = (e.clipboardData.getData('text/plain') || '').trim();
            if (!box.text.trim() && pasted && !/\s/.test(pasted) && googlePreviewUrl(pasted)) { e.preventDefault(); attachGoogleLink(pasted); }
          }} />
        {rec !== null && (
          <div className={cx('recb', recPaused && 'is-paused', recSending && 'is-sending')} role="region" aria-label="Voice note recorder">
            <button type="button" className="rec-ic rec-del" aria-label="Discard recording" title="Discard" disabled={recSending} onClick={() => endVoice(false)}>
              <Icon n="trash" />
            </button>
            <div className="rec-stat" aria-live="off">
              <span className="rec-dot" style={{ '--lvl': recPaused ? 0 : recPeak }} aria-hidden="true" />
              <span className="num rt">{secs(rec)}</span>
              {recPaused && <span className="rec-tag">Paused</span>}
            </div>
            <div className="rec-wave" aria-hidden="true">
              <span className="rec-midline" />
              {recWave.map((lvl, i) => (
                <span
                  key={i}
                  className={cx('rw-b', lvl >= 0.62 ? 'is-hi' : lvl >= 0.24 ? 'is-mid' : 'is-lo')}
                  style={{ transform: `scaleY(${Math.max(0.1, lvl).toFixed(3)})` }}
                />
              ))}
            </div>
            <div className="rec-acts">
              {stop.current?.canPause && !recSending && (
                <button
                  type="button"
                  className="rec-ic rec-pause"
                  aria-label={recPaused ? 'Resume recording' : 'Pause recording'}
                  title={recPaused ? 'Resume' : 'Pause'}
                  onClick={togglePauseVoice}
                >
                  <Icon n={recPaused ? 'microphone' : 'pause-fill'} />
                </button>
              )}
              <button type="button" className="btn rec-att" disabled={recSending} title="Attach to draft" onClick={() => endVoice(true, false)}>
                <Icon n="check" /><span className="lab">Attach</span>
              </button>
              <button type="button" className="btn orange rec-send" disabled={recSending} onClick={() => endVoice(true, true)}>
                <Icon n="paper-plane-right-fill" /><span>{recSending ? 'Sending…' : 'Send'}</span>
              </button>
            </div>
          </div>
        )}
        <div className="bar" ref={barRef} role="toolbar" aria-label="Message tools" onKeyDown={onBarKeyDown}>
          <div className="vbar-grp" aria-label="Insert">
            <button type="button" tabIndex={0} aria-label="Add reminder, poll, media or files" title="More actions (+)" aria-expanded={menu === 'add'} onPointerDown={(e) => e.stopPropagation()} onClick={() => setMenu(menu === 'add' ? null : 'add')}><Icon n="plus" /></button>
            <button type="button" tabIndex={-1} aria-label="Attach file" title="Attach file" onClick={() => choose('')}><Icon n="paperclip" /></button>
            <button type="button" tabIndex={-1} aria-label="Share Google Drive or link" title="Share Drive or link" onClick={() => choose('link')}><Icon n="google-drive-logo" /></button>
          </div>
          <span className="vbar-sep" aria-hidden="true" />
          <div className="vbar-grp" aria-label="Compose">
            <button type="button" tabIndex={-1} className={cx(fmtOpen && 'at-on')} aria-label="Text formatting" aria-pressed={fmtOpen} title="Formatting (Aa)" onClick={() => setFmtOpen(!fmtOpen)}><Icon n="text-aa" /></button>
            <button type="button" tabIndex={-1} className="v-slash-btn" aria-label="Slash commands" title="Commands (/)" onClick={() => { setMenu(null); insert(box.text && !box.text.endsWith('\n') ? '\n/' : '/'); setSlash({ q: '', i: 0 }); }}>/</button>
            <button type="button" tabIndex={-1} className={cx(isTagging && 'at-on')} aria-label="Mention someone or set a reminder" title="Mention or remind (@)" onClick={() => { setMenu(null); const t = ta.current, b = box.text.slice(0, t.selectionStart); insert(`${b && !/\s$/.test(b) ? ' ' : ''}@`); setAt({ q: '', i: 0, custom: false }); }}><Icon n="at" /></button>
            <button type="button" tabIndex={-1} aria-label="Emoji" title="Emoji" aria-expanded={menu === 'emoji'} onClick={() => setMenu(menu === 'emoji' ? null : 'emoji')}><Icon n="smiley" /></button>
            <button type="button" tabIndex={-1} aria-label="Voice note" title="Voice note" onClick={voice}><Icon n="microphone" /></button>
          </div>
          <div className="vbar-deliver" aria-label="Deliver">
            {s.manager && g.kind !== 'dm' && !parent && <button type="button" tabIndex={-1} className="mark" aria-pressed={urgent} onClick={() => { setUrgent(!urgent); ta.current?.focus(); }}><span className="sq" />Urgent</button>}
            <div className="vsend-split">
              <button tabIndex={-1} className={cx('send', ready && 'go')} aria-label="Send"><Icon n="paper-plane-right-fill" /></button>
              <Popover.Root open={schedOpen} onOpenChange={setSchedOpen}>
                <Popover.Trigger tabIndex={-1} className={cx('vsend-drop', ready && 'go')} disabled={!ready} aria-label="Schedule send" title="Schedule send">
                  <Icon n="caret-down" />
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Positioner side="top" align="end" sideOffset={8} collisionPadding={10} className="vt-pop-pos">
                    <Popover.Popup className="vt-pop-card vsch-card">
                      <ScheduleSendPop onSchedule={scheduleSend} onClose={() => setSchedOpen(false)} />
                    </Popover.Popup>
                  </Popover.Positioner>
                </Popover.Portal>
              </Popover.Root>
            </div>
          </div>
        </div>
      </form>
      <p className="reach">{busy.length && !failed ? (busy.every((x) => x.fetching) ? 'Loading link preview…' : `Uploading ${busy.length > 1 ? `${busy.length} files` : '1 file'}, ${pct}%. You can send once it is done.`) : <Reach g={g} text={box.text} urgent={urgent} thread={!!parent} />}</p>
      {taskOpen && (
        <NewTaskDialog
          initial={{ title: box.text.trim().slice(0, 120), g: g.kind === 'project' && !g.closed ? g.id : null, who: [s.me] }}
          onClose={() => setTaskOpen(false)}
          onCreated={(t) => {
            s.send(g, `📋 **Task created:** [${t.title}](/team?view=workspace&v=${s.allTasks ? 'tasks' : 'office'}&t=${t.id})`, { parent });
          }}
        />
      )}
      {hollerOpen && <ScheduleHollerModal defaultGroupId={g.id} onClose={() => setHollerOpen(false)} />}
    </>
  );
}
