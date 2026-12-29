// A conversation: the messages, threads, the people beside it, and the strips above it.
import { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Dialog, EMOJI, Faces, Icon, Rich, Steps, Time, clock, cx, dayName, dot, is, iso, list, secs, size, some, stamp, statusText, useLink, useStore } from './kit.jsx';
import { Nav, routeUrl } from './nav.js';
import { KIND_ICON, about, googlePreviewUrl, play } from './files.js';
import Composer, { EmojiPop } from './Composer.jsx';
import { Join } from './Group.jsx';
import { NewTaskDialog } from './Tasks.jsx';
import { MessageRemindPanel, formatRemindShort, remindWhoInline, remindWhoLabel } from './TaskCells.jsx';
import { InlineCommentPopover, groupThreads } from './InlineComments.jsx';

export const subOf = (g, s) => (g.kind === 'dm' ? `${s.other(g).job ? `${s.other(g).job}, ` : ''}${statusText(s.other(g)).replace(/^[A-Z]/, (c) => c.toLowerCase())}`
  : g.auto === 'all' ? 'Everyone at Vernacular' : g.auto === 'managers' ? 'Private' : g.kind === 'team' ? 'Internal' : [some(g.services), g.client && `for ${g.client}`].filter(Boolean).join(', '));
export const closedLine = (g, s) => { const d = dayName(g.closed.at); return `Closed ${d === 'Today' ? 'today' : d} by ${g.closed.by === s.me ? 'you' : s.person(g.closed.by).name}`; };

// ── files inside a message ──
function Photo({ f, more, onOpen }) {
  const url = useLink(f.thumb || f.path);
  return <button type="button" onClick={onOpen} aria-label={`Open ${f.name}`}>{url && <img src={url} alt="" loading="lazy" />}{more > 0 && <b>{more} more</b>}</button>;
}
function Video({ f }) {
  const url = useLink(f.path);
  return <video className="vid" src={url ? `${url}#t=0.1` : undefined} controls playsInline preload="metadata" aria-label={f.name} style={f.w ? { aspectRatio: `${f.w}/${f.h}`, width: f.h > f.w ? 'auto' : undefined } : undefined} />;
}
const Bars = ({ peaks }) => <svg viewBox="0 0 208 28" aria-hidden="true">{peaks.slice(0, 42).map((h, i) => <rect key={i} x={i * 5} y={14 - h / 2} width="3" height={h} fill="currentColor" />)}</svg>;
export function Sound({ f }) {
  const s = useStore();
  const au = useRef(null), wave = useRef(null);
  const [on, setOn] = useState(false), [at, setAt] = useState(0);
  useEffect(() => () => au.current?.pause(), []);
  const toggle = async () => {
    if (!au.current) {
      try {
        const a = new Audio(await s.api.link(f.path)); au.current = a;
        a.onplay = () => setOn(true); a.onpause = () => setOn(false); a.onended = () => { setAt(0); a.currentTime = 0; };
        const step = () => { setAt(a.currentTime); if (!a.paused) requestAnimationFrame(step); }; a.onplaying = step;
      } catch { s.say('That recording didn’t open. Check your connection and try again.'); return; }
    }
    if (au.current.paused) play(au.current).catch(() => s.say('This browser can’t play that recording. Download it from the files page.')); else au.current.pause();
  };
  const seek = (e) => { if (!au.current || !f.dur) return; const r = wave.current.getBoundingClientRect(); au.current.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.min(208, r.width))) * f.dur; };
  const button = <button type="button" onClick={toggle} aria-label={`${on ? 'Pause' : 'Play'} ${f.name}`}><Icon n={on ? 'pause-fill' : 'play-fill'} /></button>;
  const left = on || at ? secs(at) : f.dur ? secs(f.dur) : '';
  if (f.voice && Array.isArray(f.peaks)) return <div className="voice">{button}<div className="wave" ref={wave} onClick={seek} style={{ '--at': `${100 - Math.min(100, at / (f.dur || 1) * 100)}%` }}><Bars peaks={f.peaks} /><Bars peaks={f.peaks} /></div><small className="num">{left}</small></div>;
  return <div className="aud">{button}<span className="ft"><strong className="trunc">{f.name}</strong><small className="num">{[left, size(f.size)].filter(Boolean).join(', ')}</small></span></div>;
}
export function LinkPreview({ f, onClose }) {
  const embed = f.embed || googlePreviewUrl(f.url);
  return (
    <Dialog className="gprev" aria-label={f.name} onClose={onClose}>
      <div className="lh">
        <span className="trunc">{f.name}</span>
        <span className="gp-ext">{f.ext}</span>
        <a className="btn gp-open" href={f.url} target="_blank" rel="noopener noreferrer"><Icon n="arrow-square-out" /><span>Open</span></a>
        <button type="button" className="x" onClick={onClose} aria-label="Close"><Icon n="x" /></button>
      </div>
      <div className="gp-frame">
        {embed ? <iframe src={embed} title={f.name} allow="fullscreen" /> : <p className="hint">Preview is not available for this link.</p>}
      </div>
    </Dialog>
  );
}
export function FileCard({ f }) {
  const s = useStore();
  const [prev, setPrev] = useState(false);
  const embed = f.url ? (f.embed || googlePreviewUrl(f.url)) : null;
  const icon = f.url && f.thumb ? <img className="fc-th" src={f.thumb} alt="" loading="lazy" /> : <Icon n={KIND_ICON[f.kind] || 'file-text'} />;
  const inner = <><span className="ic">{icon}</span><span className="ft"><strong className="trunc">{f.name}</strong><small>{f.url ? f.ext : about(f)}</small></span></>;
  if (f.url && embed) {
    return (
      <>
        <div className="file-wrap">
          <button type="button" className="file file-prev" onClick={() => setPrev(true)}>{inner}<span className="fp-tag">Preview</span></button>
          <a className="file-ext" href={f.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${f.name} in a new tab`} title="Open in Google"><Icon n="arrow-square-out" /></a>
        </div>
        {prev && <LinkPreview f={f} onClose={() => setPrev(false)} />}
      </>
    );
  }
  if (f.url) return <a className="file" href={f.url} target="_blank" rel="noopener noreferrer">{inner}</a>;
  return <button type="button" className="file" onClick={() => openFile(s, f)}>{inner}</button>;
}
// PDFs open in the browser; anything else downloads
export async function openFile(s, f, download = f.kind !== 'pdf') {
  if (f.url) { window.open(f.url, '_blank', 'noopener'); return; }
  const tab = download ? null : window.open('', '_blank');
  try {
    const url = await s.api.link(f.path, download ? f.name : undefined);
    if (tab) tab.location = url; else { const a = document.createElement('a'); a.href = url; a.download = f.name; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove(); }
  } catch { tab?.close(); s.say('That file didn’t open. Check your connection and try again.'); }
}
export function Look({ files, start, onClose }) {
  const s = useStore();
  const [i, set] = useState(start);
  const url = useLink(files[i].path);
  const step = (n) => set((i + n + files.length) % files.length);
  return (
    <Dialog className="look" aria-label={files[i].name} onClose={onClose} onKeyDown={(e) => { if (files.length > 1 && e.key === 'ArrowRight') step(1); if (files.length > 1 && e.key === 'ArrowLeft') step(-1); }}>
      <div className="lh"><span className="trunc">{files[i].name}</span>{files.length > 1 && <span className="num">{i + 1} of {files.length}</span>}
        <button type="button" className="x" onClick={() => openFile(s, files[i], true)} aria-label="Download"><Icon n="download-simple" /></button><button type="button" className="x" onClick={onClose} aria-label="Close"><Icon n="x" /></button></div>
      <div className="li" onClick={(e) => e.target === e.currentTarget && onClose()}>{url ? <img src={url} alt={files[i].name} /> : <p>Loading…</p>}</div>
      {files.length > 1 && <div className="nav"><button type="button" aria-label="Photo before" onClick={() => step(-1)}><Icon n="caret-left" /></button><button type="button" className="nx" aria-label="Photo after" onClick={() => step(1)}><Icon n="caret-left" /></button></div>}
    </Dialog>
  );
}
export function Files({ files }) {
  const [look, setLook] = useState(null);
  const im = files.filter((f) => f.kind === 'image');
  return (
    <>
      {im.length > 0 && <div className="pics" data-n={Math.min(im.length, 4)}>{im.slice(0, 4).map((f, i) => <Photo key={f.path} f={f} more={i === 3 ? im.length - 4 : 0} onOpen={() => setLook(i)} />)}</div>}
      {files.filter((f) => f.kind === 'video').map((f) => <Video key={f.path} f={f} />)}
      {files.filter((f) => f.kind === 'audio').map((f) => <Sound key={f.path} f={f} />)}
      {files.filter((f) => !['image', 'video', 'audio'].includes(f.kind)).map((f, i) => <div key={f.path || i}><FileCard f={f} /></div>)}
      {look !== null && <Look files={im} start={look} onClose={() => setLook(null)} />}
    </>
  );
}

// ── one message ──
function Seen({ m, g }) {
  const s = useStore();
  const all = g.who.filter((x) => x.e !== m.u).map((x) => x.e), seen = all.filter((e) => m.seen?.includes(e)), not = all.filter((e) => !m.seen?.includes(e));
  if (!seen.length) return <p className="seen">{m.u === s.me ? `Sent to ${all.length} ${all.length === 1 ? 'person' : 'people'}. Nobody has seen it yet.` : 'Nobody has seen it yet.'}</p>;
  const names = not.map((e) => (e === s.me ? 'you' : s.first(e))).sort((a) => (a === 'you' ? -1 : 0));
  return <p className="seen num">{not.length ? `Seen by ${seen.length} of ${all.length}. Not yet by ${some(names, 4)}.` : `Seen by ${all.length > 1 ? `all ${all.length}` : s.first(all[0])}.`}</p>;
}
function ReachLine({ m }) {
  const s = useStore();
  const mine = s.reach.filter((r) => r.m === m.id && r.from === s.me);
  return mine.map((r) => {
    const p = s.person(r.to), nm = s.first(r.to);
    const ring = p.phone && <div className="rb"><a className="btn num" href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>Call {p.phone}</a></div>;
    if (r.state === 'here') return <p className="rhere" key={r.id}><span className="sq in" />{nm} is here and has seen your message.</p>;
    if (r.state === 'asked') return <div className="rch" key={r.id}><div><strong>No answer for 15 minutes</strong><p>{nm} was asked at {clock(r.at)} if they can be reached. The answer will show here.</p></div>{ring}</div>;
    return <div className="rch" key={r.id}><div><strong>{r.why ? `${r.why}. ` : ''}{r.back === 'Not today' ? 'Not back today' : `Back by ${r.back}`}</strong><p>Only you and line managers can see the reason.</p></div>{ring}</div>;
  });
}
const gap = (a, b) => new Date(b) - new Date(a) < 15 * 60e3;

export function Message({ m, before, g, inThread, hit }) {
  const s = useStore(), nav = useContext(Nav);
  const [pick, setPick] = useState(false), [sheet, setSheet] = useState(false), [sure, setSure] = useState(false), [toTask, setToTask] = useState(false);
  const [remindOpen, setRemindOpen] = useState(false), [moreOpen, setMoreOpen] = useState(false), [moreMode, setMoreMode] = useState('menu'), [remindDlg, setRemindDlg] = useState(false);
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(''), [saving, setSaving] = useState(false);
  const [openHlAnchor, setOpenHlAnchor] = useState(null);
  const ref = useRef(null), hold = useRef(0), edRef = useRef(null);
  useLayoutEffect(() => { if (hit) ref.current?.scrollIntoView({ block: 'center' }); }, [hit]);
  useLayoutEffect(() => {
    const t = edRef.current; if (!editing || !t) return;
    t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`;
  }, [editing, draft]);
  useEffect(() => {
    if (!editing) return;
    const t = edRef.current; if (!t) return;
    t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  }, [editing]);
  if (m.event) return <p className="sysl"><EventText x={m.x} /></p>;
  const more = before && !before.event && !before.gone && before.u === m.u && !before.urgent && !m.urgent && !m.gone && gap(before.at, m.at) && iso(before.at) === iso(m.at);
  const p = s.person(m.u), shut = !!g.closed, can = !m.state && !m.gone && !shut;
  const canEdit = can && m.u === s.me && (Date.now() + s.skew - new Date(m.at).getTime() < 3600e3);
  const thread = () => nav.setPanel({ thread: m.p || m.id });
  const react = (e) => { setPick(false); setSheet(false); s.react(m, e); };
  const copy = () => { setSheet(false); navigator.clipboard?.writeText(s.decode(m.x)).then(() => s.say('Copied')); };
  const copyLink = () => {
    setSheet(false);
    const url = `${window.location.origin}${routeUrl({ g: g.id, m: m.id })}`;
    navigator.clipboard?.writeText(url).then(() => s.say('Link copied'));
  };
  const startEdit = () => { setSheet(false); setPick(false); setDraft(s.decode(m.x)); setEditing(true); };
  const saveEdit = async (e) => {
    e?.preventDefault();
    if (saving) return;
    const clean = draft.trim();
    if (!clean && !(m.files && m.files.length)) { s.say('Write something first, or delete the message.'); return; }
    setSaving(true);
    const out = await s.edit(m, g, draft);
    setSaving(false);
    if (out) setEditing(false);
  };
  const editKeys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(false); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(hover:hover)').matches) saveEdit(e);
  };
  const remove = async () => {
    setSure(false);
    await s.run(s.rpc('ws_unsend', { p_id: m.id }).then(() => { const f = (m.files || []).flatMap((x) => [x.path, x.thumb]).filter(Boolean); if (f.length) s.api.remove(f); s.say('Message deleted'); }));
  };
  // on a phone, press and hold for the same choices
  const touch = can || m.x ? {
    onTouchStart: (e) => { if (editing || e.target.closest('button,a,video,textarea')) return; const { clientX: x, clientY: y } = e.touches[0]; hold.current = { x, y, t: setTimeout(() => { navigator.vibrate?.(10); setSheet(true); }, 420) }; },
    onTouchMove: (e) => { const h = hold.current; if (h && Math.hypot(e.touches[0].clientX - h.x, e.touches[0].clientY - h.y) > 8) clearTimeout(h.t); },
    onTouchEnd: () => clearTimeout(hold.current?.t), onTouchCancel: () => clearTimeout(hold.current?.t), onContextMenu: (e) => { if (is('(hover:none)')) e.preventDefault(); },
  } : {};
  const members = g.who.map((x) => s.person(x.e)).filter((x) => x.active);
  const scheduleReminder = async ({ remind_at, label, recipients, note }) => {
    setRemindOpen(false); setMoreOpen(false); setMoreMode('menu'); setRemindDlg(false);
    const out = await s.remindMessage(m.id, remind_at, recipients, label, note);
    if (out?.length) {
      const who = remindWhoLabel(recipients, s);
      s.say(`Reminder set (${who}) · ${label || formatRemindShort(remind_at)}`);
    }
  };
  const msgRems = (s.msgReminders || []).filter((r) => r.m === m.id);
  const groupedRems = [];
  for (const r of msgRems) {
    const k = `${r.at}|${r.by}`;
    let slot = groupedRems.find((x) => x.k === k);
    if (!slot) { slot = { k, at: r.at, label: r.label, by: r.by, ids: [], recipients: [] }; groupedRems.push(slot); }
    slot.ids.push(r.id);
    if (!slot.recipients.includes(r.to)) slot.recipients.push(r.to);
  }
  const cancelRemGroup = async (slot) => {
    for (const id of slot.ids) await s.deleteMsgReminder(id);
    s.say('Reminder cancelled');
  };
  const actions = [
    ['Remind me or us', 'bell', () => setRemindDlg(true), can],
    ['Reply in thread', 'chat-teardrop-text', thread, can && !inThread],
    ['Create task', 'check-square', () => setToTask(true), can],
    ['Edit message', 'pencil-simple', startEdit, canEdit],
    ['Copy link', 'link', copyLink, can],
    ['Copy text', 'file-text', copy, !!m.x],
    ['Delete message', 'trash', () => { setSheet(false); setSure(true); }, can && m.u === s.me],
  ];
  const msgHlThreads = groupThreads(s.getInlineComments('message', m.id)).filter((th) => !th.resolved);
  const hasTag = !m.gone && !!m.x && (/@\[[^\]]+\]/.test(m.x) || /(^|\s)@all\b/.test(m.x));
  const hasMyTag = !m.gone && !!m.x && (m.x.includes(`@[${s.me}]`) || /(^|\s)@all\b/.test(m.x));
  return (
    <article ref={ref} className={cx('m', more && 'more', m.urgent && !m.gone && 'urgent', hasMyTag ? 'has-my-tag' : hasTag && 'has-tag', hit && 'hit', m.state && 'wait-send', editing && 'editing')} data-cm-type={!m.gone && !m.state ? 'message' : undefined} data-cm-target={!m.gone && !m.state ? m.id : undefined} data-cm-label={g.name} {...touch}>
      {more ? <Time at={m.at} className="gut num" /> : <button type="button" className="avb" tabIndex={-1} aria-label={`${p.name}, profile`} onClick={() => nav.person(m.u)}><Av p={p} status={false} /></button>}
      <div>
        {!more && <div className="who">{m.urgent && !m.gone && <span className="urg">Urgent</span>}{hasTag && <span className="m-tag-badge">{hasMyTag ? 'Tagged you' : 'Tagged'}</span>}<button type="button" className="nm" onClick={() => nav.person(m.u)}><strong>{p.name}</strong></button><span>{g.kind === 'dm' ? p.job : s.role(g, m.u)}</span><Time at={m.at} />{m.edited && !m.gone && <span className="ed">(edited)</span>}</div>}
        {editing ? (
          <form className="edit-box" onSubmit={saveEdit}>
            <textarea ref={edRef} rows={1} value={draft} maxLength={7000} aria-label="Edit message" onChange={(e) => setDraft(e.target.value)} onKeyDown={editKeys} />
            <div className="edit-bar">
              <span className="edit-hint">Enter to save · Esc to cancel</span>
              <button type="button" className="btn" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
              <button className="btn dark" disabled={saving || (!draft.trim() && !(m.files && m.files.length))}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        ) : m.gone ? <div className="body gone">Message deleted</div> : m.x && <div className="body">{more && hasTag && <span className="m-tag-badge m-tag-inline">{hasMyTag ? 'Tagged you' : 'Tagged'}</span>}<Rich x={m.x} highlights={msgHlThreads} onHighlightClick={(th) => setOpenHlAnchor(th.anchor)} />{more && m.edited && <span className="ed"> (edited)</span>}</div>}
        {!m.gone && <ReachLine m={m} />}
        {m.urgent && !m.gone && !m.state && <Seen m={m} g={g} />}
        {m.files && <Files files={m.files} />}
        {m.state === 'sending' && <p className="st">Sending…</p>}
        {m.state === 'failed' && <p className="st bad" role="alert">{m.why || 'Not sent. Check your connection.'} <button type="button" onClick={() => s.post(m)}>Try again</button> <button type="button" onClick={() => s.discard(m)}>Delete</button></p>}
        {m.r && <div className="reacts">{m.r.map(([e, who]) => { const on = who.includes(s.me); return <button key={e} type="button" className={cx('react num', on && 'on')} aria-pressed={on} title={list(who.map((x) => (x === s.me ? 'You' : s.first(x))))} aria-label={`${e} ${who.length}, from ${list(who.map((x) => (x === s.me ? 'you' : s.first(x))))}`} onClick={() => !shut && react(e)}><em>{e}</em>{who.length}</button>; })}</div>}
        {groupedRems.length > 0 && !m.gone && (
          <div className="msg-rems">
            {groupedRems.map((slot) => (
              <span key={slot.k} className="msg-rem-pill">
                <Icon n="bell" />
                <span>Remind <strong>{remindWhoInline(slot.recipients, s)}</strong> · <b className="num">{formatRemindShort(slot.at)}</b></span>
                <button type="button" aria-label="Cancel reminder" title="Cancel reminder" onClick={() => cancelRemGroup(slot)}><Icon n="x" /></button>
              </span>
            ))}
          </div>
        )}
        {msgHlThreads.length > 0 && !m.gone && (
          <div className="msg-hl-cms">
            {msgHlThreads.map((th) => (
              <InlineCommentPopover
                key={th.id}
                type="message"
                target={m.id}
                anchor={th.anchor}
                kind="text"
                quote={th.quote}
                label={th.quote ? `“${th.quote.slice(0, 36)}${th.quote.length > 36 ? '…' : ''}”` : 'Highlight comment'}
                open={openHlAnchor === th.anchor}
                onOpenChange={(o) => setOpenHlAnchor(o ? th.anchor : null)}
                alwaysShow
              />
            ))}
          </div>
        )}
        {m.thr && !inThread && <button type="button" className="thr" onClick={thread}><Faces who={[...new Set(m.thr.map((x) => x.u))].slice(0, 3).map((e) => s.person(e))} /><strong>{m.thr.length} {m.thr.length > 1 ? 'replies' : 'reply'}</strong><span className="num">Last at {stamp(m.thr.at(-1).at)}</span></button>}
      </div>
      {can && !editing && <div className={cx('tools', (pick || remindOpen || moreOpen) && 'open')}>
        <button type="button" onClick={() => react('👍')} aria-label="React with thumbs up">👍</button><button type="button" onClick={() => react('🔥')} aria-label="React with fire">🔥</button>
        <button type="button" onClick={() => { setRemindOpen(false); setMoreOpen(false); setPick(!pick); }} aria-label="Another reaction" title="Another reaction" aria-expanded={pick}><Icon n="smiley" /></button>
        {!inThread && <button type="button" onClick={thread} aria-label="Reply in thread" title="Reply in thread"><Icon n="chat-teardrop-text" /></button>}
        <Popover.Root open={remindOpen} onOpenChange={(v) => { setRemindOpen(v); if (v) { setPick(false); setMoreOpen(false); } }}>
          <Popover.Trigger aria-label="Remind me or us about this message" title="Remind me or us">
            <Icon n="bell" />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner sideOffset={6} align="end" collisionPadding={10} className="vt-pop-pos">
              <Popover.Popup className="vt-pop-card v-mr-card">
                <MessageRemindPanel members={members} onSubmit={scheduleReminder} onCancel={() => setRemindOpen(false)} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        <Popover.Root open={moreOpen} onOpenChange={(v) => { setMoreOpen(v); if (!v) setMoreMode('menu'); if (v) { setPick(false); setRemindOpen(false); } }}>
          <Popover.Trigger className="tools-more" aria-label="More message actions" title="More actions">
            <span aria-hidden="true">•••</span>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner sideOffset={6} align="end" collisionPadding={10} className="vt-pop-pos">
              <Popover.Popup className={cx('vt-pop-card', moreMode === 'remind' && 'v-mr-card')}>
                {moreMode === 'remind' ? (
                  <MessageRemindPanel members={members} onSubmit={scheduleReminder} onCancel={() => setMoreMode('menu')} />
                ) : (
                  <>
                    <div className="vt-pop-head">Message actions</div>
                    <button type="button" className="vt-pop-item" onClick={() => setMoreMode('remind')}>
                      <Icon n="bell" className="vt-at-ic" />
                      <span>Remind me / us…</span>
                      <Icon n="caret-right" className="vt-pop-ck" />
                    </button>
                    <button type="button" className="vt-pop-item" onClick={() => { setMoreOpen(false); setToTask(true); }}>
                      <Icon n="check-square" />
                      <span>Create task</span>
                    </button>
                    {canEdit && (
                      <button type="button" className="vt-pop-item" onClick={() => { setMoreOpen(false); startEdit(); }}>
                        <Icon n="pencil-simple" />
                        <span>Edit message</span>
                      </button>
                    )}
                    <button type="button" className="vt-pop-item" onClick={() => { setMoreOpen(false); copyLink(); }}>
                      <Icon n="link" />
                      <span>Copy link</span>
                    </button>
                    {m.x && (
                      <button type="button" className="vt-pop-item" onClick={() => { setMoreOpen(false); copy(); }}>
                        <Icon n="file-text" />
                        <span>Copy text</span>
                      </button>
                    )}
                    {m.u === s.me && (
                      <>
                        <div className="vt-pop-div" />
                        <button type="button" className="vt-pop-item danger" onClick={() => { setMoreOpen(false); setSure(true); }}>
                          <Icon n="trash" />
                          <span>Delete message</span>
                        </button>
                      </>
                    )}
                  </>
                )}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        {pick && <EmojiPop className="emo-msg" onPick={react} onClose={() => setPick(false)} />}
      </div>}
      {remindDlg && (
        <Dialog className="ask v-mr-dlg" aria-label="Set message reminder" onClose={() => setRemindDlg(false)}>
          <MessageRemindPanel members={members} onSubmit={scheduleReminder} onCancel={() => setRemindDlg(false)} />
        </Dialog>
      )}
      {sheet && <Dialog className="ask sheet" aria-label="Message" onClose={() => setSheet(false)}>{can && <div className="emo">{EMOJI.slice(0, 12).map((e) => <button key={e} type="button" onClick={() => react(e)} aria-label={`React with ${e}`}>{e}</button>)}</div>}{actions.filter((a) => a[3]).map(([t, ic, f]) => <button key={t} type="button" className="opt" onClick={() => { setSheet(false); f(); }}><Icon n={ic} />{t}</button>)}</Dialog>}
      {toTask && <NewTaskDialog initial={{ title: s.decode(m.x).split('\n')[0].slice(0, 120) || m.files?.[0]?.name || '', desc: s.decode(m.x), g: g.kind === 'project' && !g.closed ? g.id : null, src: m.id, who: [s.me] }} onClose={() => setToTask(false)} onCreated={(t) => nav.task(t.id)} />}
      {sure && <Dialog className="ask shutd" aria-labelledby={`del-${m.id}`} onClose={() => setSure(false)}><form onSubmit={(e) => { e.preventDefault(); remove(); }}><header><div><h2 id={`del-${m.id}`}>Delete this message?</h2><p>It goes for everyone{m.files ? ', with its files' : ''}. This can’t be undone.</p></div></header>{m.x && <blockquote><Rich x={m.x.length > 160 ? `${m.x.slice(0, 160)}…` : m.x} links={false} /></blockquote>}<footer><button type="button" className="btn" onClick={() => setSure(false)}>Keep it</button><button className="btn dark">Delete message</button></footer></form></Dialog>}
    </article>
  );
}
// "You created this group and added Tunde and Zainab."
function EventText({ x }) {
  const s = useStore();
  let n = 0;
  return x.replace(/@\[([^\]]+)\]/g, (_, e) => { const first = n++ === 0; return e !== s.me ? s.first(e) : first ? 'You' : 'you'; });
}

// ── the conversation ──
// inCall: shown beside a Holler, on top of the conversation that was open before
export default function Chat({ g, at, inCall }) {
  const s = useStore(), nav = useContext(Nav);
  const box = s.msgs[g.id], el = useRef(null), stick = useRef(true), keep = useRef(null), placed = useRef(false), top = useRef(0);
  const [far, setFar] = useState(false), [err, setErr] = useState('');
  const newAt = useRef(null);
  const load = () => { setErr(''); s.load(g.id, at).then(() => s.show(g.id), (e) => setErr(e.message)); s.loadGroupInlineComments(g.id); };
  useEffect(() => { const under = inCall ? s.open : null; s.show(g.id); newAt.current = s.newFrom[g.id] || null; load(); return () => { s.open = under; }; }, [g.id, at]); // eslint-disable-line react-hooks/exhaustive-deps

  const msgs = box?.list || [];
  const fresh = newAt.current && msgs.find((m) => !m.event && m.u !== s.me && new Date(m.at) > new Date(newAt.current));
  const last = msgs.at(-1);
  useLayoutEffect(() => {
    const e = el.current; if (!e || !box) return;
    if (keep.current !== null) { e.scrollTop = e.scrollHeight - keep.current; keep.current = null; return; }
    if (!placed.current) {
      placed.current = true;
      if (at) { stick.current = false; return; }
      e.scrollTop = e.scrollHeight;
      const n = e.querySelector('.day.new'); // start from the first new message when there is more than a screen of them
      const y = n ? n.getBoundingClientRect().top - e.getBoundingClientRect().top : 0;
      if (y < 0) { e.scrollTop += y - 16; stick.current = false; }
      return;
    }
    if (stick.current || (last?.u === s.me && last?.state === 'sending')) { e.scrollTop = e.scrollHeight; stick.current = true; }
  }, [box, msgs, last?.id, last?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  // pictures, the keyboard and the join form change the height: stay at the bottom if that is where we were
  useEffect(() => { const e = el.current; const o = new ResizeObserver(() => { if (stick.current && placed.current) e.scrollTop = e.scrollHeight; }); o.observe(e); return () => o.disconnect(); }, []);
  const scrolled = () => {
    const e = el.current; const down = e.scrollHeight - e.scrollTop - e.clientHeight;
    // only a move up by hand lets go of the bottom; content growing above it does not
    if (down < 60) stick.current = true; else if (e.scrollTop < top.current - 4) stick.current = false;
    top.current = e.scrollTop; setFar(down > 500);
    if (e.scrollTop < 200 && box?.more && !box.busy) { keep.current = e.scrollHeight - e.scrollTop; s.older(g.id); }
  };
  const settle = () => { if (stick.current && placed.current) el.current.scrollTop = el.current.scrollHeight; };
  const joining = s.joining(g);
  let day = '';
  return (
    <>
      <div className={cx('log', g.closed && 'shut')} ref={el} tabIndex={-1} onScroll={scrolled} onLoadCapture={settle} onLoadedMetadataCapture={settle}>
        {box && !box.more && (g.kind === 'dm' ? <p className="sysl first">This is the start of your chat with {s.first(s.other(g).e)}.</p> : !inCall && <section className="start"><h2>{g.name}</h2><p>{subOf(g, s)}.</p><Steps /></section>)}
        {!box && <p className="sysl first">{err || 'Loading messages…'} {err && <button type="button" className="btn" onClick={load}>Try again</button>}</p>}
        {box?.more && <p className="sysl first">Loading earlier messages…</p>}
        {msgs.map((m, i) => {
          const d = dayName(m.at), head = d !== day; day = d;
          return <Fragment key={m.id}>{head && <div className="day">{d}</div>}{m === fresh && <div className="day new">New</div>}<Message m={m} before={head || m === fresh ? null : msgs[i - 1]} g={g} hit={at && (m.id === at || m.thr?.some((x) => x.id === at))} /></Fragment>;
        })}
        {joining && <Join g={g} />}
      </div>
      {far && <button type="button" className="btn latest" onClick={() => { el.current.scrollTo({ top: 1e9 }); }}><Icon n="caret-down" />Latest</button>}
      {g.closed ? <div className="foot"><p><strong>This project is closed.</strong> You can still read and search everything here.{s.manager ? '' : ' Ask a line manager to reopen it.'}</p>{s.manager && <button type="button" className="btn" onClick={() => nav.reopen(g)}>Reopen project</button>}</div>
        : joining || (g.kind === 'dm' && !s.other(g).active) ? <div className="foot" hidden={joining}><p>{s.other(g).name} is no longer in the workspace. You can still read this chat.</p></div>
          : <Composer key={g.id} g={g} label={`Message ${g.kind === 'dm' ? s.first(s.other(g).e) : g.name}`} focus={g.id} onSent={() => { stick.current = true; }} />}
    </>
  );
}

// ── beside the conversation ──
export function ThreadPanel({ g, id, at }) {
  const s = useStore(), nav = useContext(Nav);
  const m = s.msgs[g.id]?.list.find((x) => x.id === id), el = useRef(null), n = m?.thr?.length || 0;
  useLayoutEffect(() => { if (el.current && !at) el.current.scrollTop = el.current.scrollHeight; }, [n, id, at]);
  return (
    <>
      <div className="phead"><div><h2>Thread</h2><p className="trunc">{s.title(g)}</p></div><button type="button" className="x" aria-label="Close thread" onClick={() => nav.setPanel(null)}><Icon n="x" /></button></div>
      <div className="pbody" ref={el}>{m ? <><Message m={m} g={g} inThread />{n > 0 && <div className="day">{n} {n > 1 ? 'replies' : 'reply'}</div>}{(m.thr || []).map((x, i) => <Message key={x.id} m={x} before={m.thr[i - 1]} g={g} inThread hit={x.id === at} />)}</> : <p className="sysl">That message is not here any more.</p>}</div>
      {m && !g.closed && !m.state && !m.gone && !s.joining(g) && <Composer key={id} g={g} parent={id} label="Reply" focus={id} />}
    </>
  );
}
export function PeoplePanel({ g }) {
  const s = useStore(), nav = useContext(Nav);
  const who = g.who.map((x) => s.person(x.e)), files = (s.msgs[g.id]?.list || []).flatMap((m) => [m, ...(m.thr || [])]).flatMap((m) => m.files || []);
  const docs = files.filter((f) => !['image', 'video', 'audio'].includes(f.kind)).slice(-3).reverse();
  const section = (t, d) => { const a = who.filter((p) => dot(p) === d); return a.length > 0 && <><h3>{t}<span className="num">{a.length}</span></h3>{a.map((p) => <button type="button" className="pp" key={p.e} onClick={() => nav.person(p.e)}><Av p={p} /><div><strong className="trunc">{p.name}{p.e === s.me ? ' (you)' : ''}</strong><small className="trunc">{s.role(g, p.e)}</small></div><span className="when num">{statusText(p).replace(/^In since /, '').replace(' since ', ', ')}</span></button>)}</>; };
  return (
    <>
      <div className="phead"><h2>People</h2><button type="button" className="x" aria-label="Close" onClick={() => nav.setPanel(null)}><Icon n="x" /></button></div>
      <div className="pbody">{section('In since', 'in')}{section('Busy', 'busy')}{section('Out', 'off')}
        {docs.length > 0 && <><h3>Files</h3>{docs.map((f, i) => <FileCard key={f.path || i} f={f} />)}</>}
        {files.length > 0 && <button type="button" className="btn allf" onClick={() => nav.go({ g: g.id, v: 'info' })}>See all files</button>}</div>
    </>
  );
}
