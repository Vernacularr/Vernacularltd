// The message box: text, tags, emoji, files, voice notes, urgent, and a line that says who it will reach before it is sent.
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { Av, EMOJI, Icon, cx, list, resting, secs, some, useAway, useStore } from './kit.jsx';
import { KIND_ICON, MAX_MB, about, add, googlePreviewUrl, linkCard, record } from './files.js';

const PICK = [
  ['image/*,video/*', 'image', 'Photos and videos', 'Choose as many as you like'], ['audio/*', 'music-notes', 'Audio', 'Music, interviews, voice recordings'],
  ['', 'file-text', 'Documents', 'PDF, Word, Excel and any other file'], ['link', 'google-drive-logo', 'Google Drive or a link', 'Share a Doc, Sheet, folder or web page'],
  ['camera', 'camera', 'Take a photo', 'Opens your camera']];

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
  if (g.kind === 'project') return <>Goes to <strong>{n} {n === 1 ? 'person' : 'people'}</strong>.{mail(others)}</>;
  return tagged.length ? <>Alerts <strong>{list(tagged.map((p) => p.name.split(' ')[0]))}</strong>.{mail(tagged)}</> : 'Nobody is alerted unless you tag them.';
}

export function EmojiPop({ onPick, onClose, className }) {
  const ref = useAway(true, onClose);
  return <div ref={ref} className={cx('pop emo', className)} role="group" aria-label="Emoji">{EMOJI.map((e) => <button key={e} type="button" onClick={() => onPick(e)} aria-label={e}>{e}</button>)}</div>;
}

export default function Composer({ g, parent = null, label, onSent, focus }) {
  const s = useStore();
  const key = parent || g.id;
  const box = (s.drafts[key] ||= { text: '', files: [] });
  const [, redraw] = useReducer((x) => x + 1, 0);
  const alive = useRef(true);
  const changed = () => alive.current && redraw();
  const ta = useRef(null), form = useRef(null);
  const [urgent, setUrgent] = useState(false);
  const [menu, setMenu] = useState(null); // add | emoji
  const [link, setLink] = useState(null); // { url, name, rename, loading, meta, err }
  const linkReq = useRef(0);
  const [bad, setBad] = useState('');
  const [rec, setRec] = useState(null);
  const stop = useRef(null);
  const [at, setAt] = useState(null); // {q, i}

  useEffect(() => { alive.current = true; return () => { alive.current = false; stop.current?.(false); }; }, []);
  useLayoutEffect(() => { const t = ta.current; if (!t) return; t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }, [box.text, !!rec]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focus && matchMedia('(hover:hover)').matches) ta.current?.focus({ preventScroll: true }); }, [focus]);

  const busy = box.files.filter((x) => !x.done), failed = box.files.some((x) => x.failed);
  const ready = (box.text.trim() || box.files.length) && !busy.length && !rec;

  const write = (v) => { box.text = v; redraw(); };
  const people = g.who.filter((x) => x.e !== s.me).map((x) => s.person(x.e)).filter((p) => p.active);
  const options = at && g.kind !== 'dm' ? [...people.filter((p) => p.name.toLowerCase().includes(at.q.toLowerCase())), ...('all'.startsWith(at.q.toLowerCase()) ? ['all'] : [])].slice(-7) : [];
  const look = () => {
    const t = ta.current, m = t.value.slice(0, t.selectionStart).match(/(?:^|\s)@([\p{L}\p{M} '’-]{0,30})$/u);
    setAt((was) => (m ? { q: m[1], i: was?.q === m[1] ? was.i : 0 } : null));
  };
  const insert = (text, cut = 0) => {
    const t = ta.current, a = t.selectionStart ?? box.text.length, b = t.selectionEnd ?? a;
    const head = box.text.slice(0, a - cut) + text;
    write(head + box.text.slice(b));
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(head.length, head.length); });
  };
  const tag = (p) => { insert(`@${p === 'all' ? 'all' : p.name} `, at.q.length + 1); setAt(null); };

  const take = (files) => {
    const big = files.filter((f) => f.size > MAX_MB * 1048576), ok = files.filter((f) => f.size && f.size <= MAX_MB * 1048576);
    const room = 20 - box.files.length;
    ok.slice(0, room).forEach((f) => box.files.push(add(s.api, g.id, f, null, changed)));
    setBad(big.length ? `${big.length > 1 ? `${big.length} files are` : `“${big[0].name}” is`} over ${MAX_MB} MB. Share ${big.length > 1 ? 'them' : 'it'} from Google Drive instead.` : ok.length > room ? 'Up to 20 files in one message.' : '');
    redraw(); ta.current?.focus();
  };
  const choose = (kind) => {
    setMenu(null);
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
        setLink((cur) => {
          if (!cur || cur.url.trim() !== raw) return cur;
          return { ...cur, loading: false, meta: meta || null, ...(meta?.private && !cur.name ? { rename: true } : {}) };
        });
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
    box.files.push(item);
    changed();
    Promise.resolve(s.api.preview?.(raw)).catch(() => null).then((meta) => {
      if (item.gone) return;
      item.file = linkCard(raw, '', meta) || base;
      item.done = true; item.part = 1; item.fetching = false;
      changed();
    });
  };
  const voice = async () => {
    try {
      setRec(0);
      const end = await record((t) => alive.current && setRec(t));
      if (!alive.current) { end(false); return; }
      stop.current = end;
    } catch { setRec(null); s.say('Your microphone is blocked or not connected. Allow it in your browser, then try again.'); }
  };
  const endVoice = async (keep) => {
    const end = stop.current; if (!end) return; stop.current = null;
    const v = await end(keep); if (!alive.current) return;
    setRec(null); if (v) box.files.push(add(s.api, g.id, v.file, v.extra, changed)); redraw();
  };
  const send = (e) => {
    e?.preventDefault();
    if (busy.length && !failed) s.say('Your files are still uploading');
    if (!ready) return;
    const files = box.files.map((x) => x.file), text = box.text;
    s.drafts[key] = { text: '', files: [] }; setUrgent(false); setBad(''); setAt(null);
    s.send(g, text, { parent, files, urgent });
    redraw(); onSent?.(); ta.current?.focus();
  };
  const keys = (e) => {
    if (options.length) {
      const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); setAt({ ...at, i: (at.i + d + options.length) % options.length }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); tag(options[Math.min(at.i, options.length - 1)]); return; }
      if (e.key === 'Escape') { e.stopPropagation(); setAt(null); return; }
    }
    // on phones Enter makes a new line, as in every other chat app
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(hover:hover)').matches) send(e);
  };
  // files dropped anywhere on the conversation
  useEffect(() => {
    if (parent) return undefined;
    const main = form.current.closest('.main');
    const on = (e) => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); main.classList.toggle('drop', e.type === 'dragover'); if (e.type === 'drop') take([...e.dataTransfer.files]); };
    ['dragover', 'drop', 'dragleave'].forEach((t) => main.addEventListener(t, on));
    return () => { main.classList.remove('drop'); ['dragover', 'drop', 'dragleave'].forEach((t) => main.removeEventListener(t, on)); };
  }, [g.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const menuRef = useAway(menu === 'add', () => setMenu(null));

  const pct = busy.length ? Math.round(busy.reduce((t, x) => t + x.part, 0) / busy.length * 100) : 0;
  return (
    <>
      <form ref={form} className={cx('comp', urgent && 'urg', rec !== null && 'rec')} onSubmit={send}>
        {options.length > 0 && <div className="pop ats" role="listbox" aria-label="Tag someone">{options.map((p, i) => (
          <button key={p.e || 'all'} type="button" role="option" aria-selected={i === at.i} className={cx('opt', i === at.i && 'cur')} onPointerDown={(e) => e.preventDefault()} onClick={() => tag(p)}>
            {p === 'all' ? <><strong style={{ fontWeight: 600 }}>@all</strong><small>Alerts everyone right away</small></> : <><Av p={p} /><span className="trunc">{p.name}</span><small className="trunc">{s.role(g, p.e)}</small></>}
          </button>))}</div>}
        {menu === 'add' && <div className="pop adds" ref={menuRef}>{PICK.map(([k, ic, t, d]) => <button key={t} type="button" className={cx('opt', k === 'camera' && 'cam')} onClick={() => choose(k)}><Icon n={ic} /><span>{t}<small>{d}</small></span></button>)}</div>}
        {menu === 'emoji' && <EmojiPop className="emo-comp" onClose={() => setMenu(null)} onPick={(e) => { insert(e); setMenu(null); }} />}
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
        <textarea ref={ta} rows={1} placeholder={label} aria-label={label} value={box.text} maxLength={7000} enterKeyHint="send"
          onChange={(e) => { write(e.target.value); look(); }} onClick={look} onKeyDown={keys} onBlur={() => setTimeout(() => alive.current && setAt(null), 150)}
          onPaste={(e) => {
            const f = [...e.clipboardData.files];
            if (f.length) { e.preventDefault(); take(f); return; }
            const pasted = (e.clipboardData.getData('text/plain') || '').trim();
            if (!box.text.trim() && pasted && !/\s/.test(pasted) && googlePreviewUrl(pasted)) { e.preventDefault(); attachGoogleLink(pasted); }
          }} />
        {rec !== null && <div className="recb"><span className="dot" /><span>Recording</span><span className="num rt">{secs(rec)}</span><button type="button" className="btn" onClick={() => endVoice(false)}>Delete</button><button type="button" className="btn dark" onClick={() => endVoice(true)}>Done</button></div>}
        <div className="bar">
          <button type="button" aria-label="Add photos, video, audio or files" title="Add photos, video, audio or files" aria-expanded={menu === 'add'} onClick={() => setMenu(menu === 'add' ? null : 'add')}><Icon n="plus" /></button>
          {g.kind !== 'dm' && <button type="button" aria-label="Tag someone" title="Tag someone" onClick={() => { const t = ta.current, b = box.text.slice(0, t.selectionStart); insert(`${b && !/\s$/.test(b) ? ' ' : ''}@`); setAt({ q: '', i: 0 }); }}><Icon n="at" /></button>}
          <button type="button" aria-label="Emoji" title="Emoji" aria-expanded={menu === 'emoji'} onClick={() => setMenu(menu === 'emoji' ? null : 'emoji')}><Icon n="smiley" /></button>
          <button type="button" aria-label="Voice note" title="Voice note" onClick={voice}><Icon n="microphone" /></button>
          {s.manager && g.kind !== 'dm' && !parent && <button type="button" className="mark" aria-pressed={urgent} onClick={() => { setUrgent(!urgent); ta.current?.focus(); }}><span className="sq" />Urgent</button>}
          <button className={cx('send', ready && 'go')} aria-label="Send"><Icon n="paper-plane-right-fill" /></button>
        </div>
      </form>
      <p className="reach">{busy.length && !failed ? (busy.every((x) => x.fetching) ? 'Loading link preview…' : `Uploading ${busy.length > 1 ? `${busy.length} files` : '1 file'}, ${pct}%. You can send once it is done.`) : <Reach g={g} text={box.text} urgent={urgent} thread={!!parent} />}</p>
    </>
  );
}
