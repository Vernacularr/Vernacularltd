// The full Holler screen: Grid/Spotlight, Pin, Raise hand, Live Captions (CC), Recording,
// Meeting Notes & Bots, Add anyone mid-call (upgrades DM → group Holler), Chat, and custom Settings.
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Dialog, Faces, Icon, Steps, clock, colors, cx, list, secs, some, statusText, useAway, useStore } from './kit.jsx';
import Chat, { ThreadPanel } from './Chat.jsx';
import { Nav, routeUrl } from './nav.js';
import { add as uploadFile } from './files.js';

function Video({ stream, mirror, className }) {
  const ref = useRef(null);
  useEffect(() => { const v = ref.current; if (v && v.srcObject !== stream) v.srcObject = stream; v?.play().catch(() => {}); }, [stream]);
  return <video ref={ref} autoPlay muted playsInline className={cx(mirror && 'mir', className)} />;
}

function Tile({ e, g, pinned, onPin }) {
  const s = useStore(), c = s.call, me = e === s.me, p = s.person(e), q = c.muted(e), cam = c.stream(e, 'cam'), peer = c.peer(e), [bg, fg] = colors(p), pic = !cam && s.photo(p);
  const hand = c.handUp(e);
  const small = !me && c.stuck(e) ? 'Can’t connect, still trying' : !me && (!peer || (peer.conn !== 'connected' && peer.conn !== 'disconnected')) ? 'Connecting' : peer?.conn === 'disconnected' ? 'Reconnecting' : q ? 'Muted' : c.talk === e ? 'Talking' : s.role(g, e) || 'Listening';
  const talking = c.talk === e && !q;
  return (
    <div className={cx('tile', talking && 'talk', cam && 'live', (cam || pic) && 'media', pinned && 'pinned', hand && 'hand-up')} style={{ '--c': bg, '--t': fg, ...(pic && { backgroundImage: `url(${pic})` }) }}>
      {cam && <Video stream={cam} mirror={me && !c.back} />}
      {!cam && !pic && <span className="ini" aria-hidden="true">{p.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span>}
      {hand && <span className="h-hand-badge" role="status"><Icon n="hand-waving" /><span>Hand raised</span></span>}
      <button type="button" className={cx('h-pin-btn', pinned && 'on')} aria-label={pinned ? `Unpin ${p.name}` : `Spotlight ${p.name}`} title={pinned ? 'Unpin' : 'Spotlight'} onClick={() => onPin(pinned ? null : e)}>
        <Icon n="push-pin" />
      </button>
      <div className="tn">
        <div><strong className="trunc">{p.name}{me ? ' (you)' : ''}</strong><small className="trunc">{small}</small></div>
        {talking && <span className="tk-step" aria-hidden="true"><Steps /></span>}
        {me && cam && <button type="button" className="flip" aria-label="Switch between front and back camera" onClick={() => c.toggleCam(true)}><Icon n="camera-rotate" /></button>}
        {q ? <span className="mq"><Icon n="microphone-slash" label="Muted" /></span> : !me && <button type="button" aria-label={`Mute ${p.name}`} title={`Mute ${s.first(e)}`} onClick={() => c.mute(e)}><Icon n="microphone" /></button>}
      </div>
    </div>
  );
}

// Custom @base-ui/react Device Picker (ZERO native <select>)
function DevicePopover({ label, value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value) || options[0];
  return (
    <div className="hset-row">
      <span className="hset-lbl">{label}</span>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className="vt-ctl pick hset-btn">
          <span className="trunc">{cur?.label || 'Default'}</span>
          <Icon n="caret-down" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="top" align="start" sideOffset={6} collisionPadding={10} className="vt-pop-pos">
            <Popover.Popup className="vt-pop-card hset-pop">
              <div className="vt-pop-head">{label}</div>
              {options.map((o) => (
                <button key={o.value || 'def'} type="button" className={cx('vt-pop-item', value === o.value && 'selected')} onClick={() => { onChange(o.value); setOpen(false); }}>
                  <span className="trunc">{o.label}</span>
                  {value === o.value && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

function Settings({ onClose, inline = false }) {
  const s = useStore(), c = s.call, awayRef = useAway(!inline, onClose), [all, setAll] = useState([]);
  useEffect(() => {
    const f = () => navigator.mediaDevices?.enumerateDevices?.().then(setAll).catch(() => {});
    f();
    navigator.mediaDevices?.addEventListener?.('devicechange', f);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', f);
  }, []);
  const opts = (kind, lbl) => {
    const a = all.filter((d) => d.kind === kind && d.deviceId);
    const listOut = a.map((d, i) => ({ value: d.deviceId === 'default' ? '' : d.deviceId, label: d.label || `${lbl} ${i + 1}` }));
    if (!a.some((d) => d.deviceId === 'default')) listOut.unshift({ value: '', label: 'Default' });
    return listOut;
  };
  return (
    <div className={cx('snd', inline ? 'is-inline' : 'pop')} ref={inline ? undefined : awayRef}>
      <DevicePopover label="Microphone" value={c.devices.mic} options={opts('audioinput', 'Microphone')} onChange={(v) => c.pick('mic', v)} />
      {'setSinkId' in HTMLMediaElement.prototype && <DevicePopover label="Speaker" value={c.devices.speaker} options={opts('audiooutput', 'Speaker')} onChange={(v) => c.pick('speaker', v)} />}
      <DevicePopover label="Camera" value={c.devices.cam} options={opts('videoinput', 'Camera')} onChange={(v) => c.pick('cam', v)} />
      <button type="button" className="btn snd-reset" onClick={() => { c.resetAudio(); onClose(); }}>Reset audio</button>
    </div>
  );
}

export function CallClock({ since }) {
  const s = useStore(), [, t] = useState(0);
  useEffect(() => { const i = setInterval(() => t((x) => x + 1), 1000); return () => clearInterval(i); }, []);
  return <span className="num">{secs((Date.now() - (since ?? s.call.from)) / 1000)}</span>;
}

function Beside({ g, onLeave, onClose }) {
  const nav = useContext(Nav), [thread, setThread] = useState(null);
  const mine = useMemo(() => ({ ...nav, setPanel: (p) => setThread(p?.thread || null), ...Object.fromEntries(['go', 'home', 'person', 'message', 'reopen'].map((k) => [k, (...a) => { onLeave(); nav[k](...a); }])) }), [nav]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Nav.Provider value={mine}>
      <aside className="panel main hchat" aria-label="Chat">
        {thread ? <ThreadPanel key={thread} g={g} id={thread} /> : <><div className="phead"><h2>Chat</h2><button type="button" className="x" aria-label="Close chat" onClick={onClose}><Icon n="x" /></button></div><Chat g={g} inCall /></>}
      </aside>
    </Nav.Provider>
  );
}

// ── People & Add anyone mid-call drawer (works even in 1-on-1 DMs!) ──
function PeopleDrawer({ g, pinned, onPin, onClose }) {
  const s = useStore(), c = s.call;
  const [q, setQ] = useState(''), [busyEmail, setBusyEmail] = useState(''), [ringingAll, setRingingAll] = useState(false);
  const here = c.here;
  const inGroupRest = g.who.map((x) => s.person(x.e)).filter((p) => p.active && !here.includes(p.e));
  const others = s.team.filter((p) => !here.includes(p.e) && !inGroupRest.some((x) => x.e === p.e));
  const match = (p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()) || (p.job || '').toLowerCase().includes(q.trim().toLowerCase());
  const addCall = async (e) => {
    setBusyEmail(e);
    if (g.who.some((w) => w.e === e)) c.ask(e);
    else await s.inviteToHoller(g.id, e);
    setBusyEmail('');
  };
  const ringAll = async () => {
    setRingingAll(true);
    await s.ringAllInHoller(g.id);
    setRingingAll(false);
  };
  const copyLink = () => {
    const url = `${window.location.origin}${routeUrl({ g: g.id })}`;
    navigator.clipboard?.writeText(url).then(() => s.say('Holler link copied'));
  };
  const orderedHere = [...here].sort((a, b) => Number(c.handUp(b)) - Number(c.handUp(a)));
  return (
    <aside className="who-in h-people" aria-label="People in this Holler">
      <div className="ah"><h2>People ({here.length})</h2><button type="button" className="x" aria-label="Close list" onClick={onClose}><Icon n="x" /></button></div>
      <div className="hp-sec">
        <h3>In this Holler</h3>
        {orderedHere.map((e) => {
          const p = s.person(e);
          const hand = c.handUp(e);
          return (
            <div className="cp" key={e}>
              <Av p={p} />
              <div><strong className="trunc">{p.name}{e === s.me ? ' (you)' : ''}</strong><small className="trunc">{hand ? 'Hand raised' : c.muted(e) ? 'Muted' : c.talk === e ? 'Talking' : 'Listening'}</small></div>
              {hand && <Icon n="hand-waving" className="hp-hand" />}
              <button type="button" className={cx('vt-ic-btn', pinned === e && 'on')} aria-label="Spotlight" title="Spotlight" onClick={() => onPin(pinned === e ? null : e)}><Icon n="push-pin" /></button>
            </div>
          );
        })}
      </div>
      <div className="hp-sec hp-add">
        <div className="hp-sec-hd">
          <h3>Add anyone at Vernacular</h3>
          {g.kind !== 'dm' && inGroupRest.length > 0 && (
            <button type="button" className="btn hp-ring-all" disabled={ringingAll} onClick={ringAll}>
              <Icon n="bell" />
              <span>{ringingAll ? 'Ringing…' : 'Ring everyone'}</span>
            </button>
          )}
        </div>
        <input className="inp" placeholder="Search teammates…" value={q} onChange={(e) => setQ(e.target.value)} />
        {g.kind === 'dm' && <p className="who-note">Adding a teammate seamlessly moves this call into a group Holler.</p>}
        {[...inGroupRest, ...others].filter(match).map((p) => (
          <div className="cp" key={p.e}>
            <Av p={p} />
            <div><strong className="trunc">{p.name}</strong><small className="trunc">{p.job || statusText(p)}</small></div>
            {c.asked.includes(p.e) ? <span className="cal">Calling</span>
              : <button type="button" className="btn" disabled={busyEmail === p.e} onClick={() => addCall(p.e)}>{busyEmail === p.e ? '…' : g.who.some((w) => w.e === p.e) ? 'Call' : 'Add & Call'}</button>}
          </div>
        ))}
        <button type="button" className="btn hp-copy" onClick={copyLink}><Icon n="link" /><span>Copy invite link</span></button>
      </div>
    </aside>
  );
}

// ── Meeting Notes, Transcript, Recording & Meeting Notes Bots drawer ──
function NotesDrawer({ g, onClose }) {
  const s = useStore(), c = s.call, nav = useContext(Nav);
  const [title, setTitle] = useState(`${g.kind === 'dm' ? `Holler with ${s.first(s.other(g).e)}` : g.name} — Notes`);
  const [notes, setNotes] = useState(c.notesDraft || '');
  const [saving, setSaving] = useState(false);
  const [savedPg, setSavedPg] = useState(null);
  const [guestLink, setGuestLink] = useState('');
  const botsEnabled = [...(s.integrations?.workspace || []), ...(s.integrations?.mine || [])].some((x) => x.provider === 'meeting_notes' && x.status === 'connected');

  useEffect(() => {
    if (botsEnabled) {
      s.getHollerGuestLink(g.id).then((out) => {
        if (out?.code) setGuestLink(`${window.location.origin}${routeUrl({ holler: out.code })}${out.guest_token ? `&bot=${out.guest_token}` : ''}`);
      });
    }
  }, [g.id, botsEnabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (saving) return;
    setSaving(true);
    let recMeta = null;
    if (c.lastRecording?.blob && g.kind !== 'holler') {
      try {
        const f = new File([c.lastRecording.blob], c.lastRecording.filename, { type: c.lastRecording.mime });
        recMeta = await new Promise((resolve) => {
          const item = uploadFile(s.api, g.id, f, { dur: c.lastRecording.durationSecs }, () => {
            if (item.done && !item.failed) resolve(item.file);
            else if (item.failed) resolve(null);
          });
        });
      } catch { recMeta = null; }
    }
    const transcriptText = c.transcript.map((line) => `[${clock(line.at)}] ${s.person(line.who).name}: ${line.text}`).join('\n');
    const out = await s.saveHollerNotes({
      group: g.id,
      title: title.trim() || `${g.name} — Notes`,
      notes,
      transcript: transcriptText,
      recording: recMeta,
      durationSecs: Math.max(1, Math.round((Date.now() - c.from) / 1000)),
      attendees: c.here,
    });
    setSaving(false);
    if (out?.url_pg) setSavedPg(out.url_pg);
  };

  return (
    <aside className="who-in h-notes" aria-label="Meeting notes and transcript">
      <div className="ah"><h2>Notes &amp; Bots</h2><button type="button" className="x" aria-label="Close notes" onClick={onClose}><Icon n="x" /></button></div>
      <div className="hn-body">
        <label className="sl">Title<input className="inp" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="sl">Notes &amp; action items
          <textarea className="inp hn-ta" rows={6} placeholder="Capture key decisions, owners, and next steps…" value={notes} onChange={(e) => { setNotes(e.target.value); c.notesDraft = e.target.value; }} />
        </label>
        {c.lastRecording && (
          <div className="hn-rec">
            <div><Icon n="record" /><span>Recording ready ({secs(c.lastRecording.durationSecs)})</span></div>
            <a className="btn" href={c.lastRecording.url} download={c.lastRecording.filename}><Icon n="download-simple" /><span>Download</span></a>
          </div>
        )}
        <button type="button" className="btn orange hn-save" disabled={saving} onClick={save}>
          <Icon n="note-pencil" /><span>{saving ? 'Saving…' : 'Save to Meeting Notes'}</span>
        </button>
        {savedPg && (
          <button type="button" className="btn hn-open" onClick={() => { c.full = false; s.bump(); nav.go({ v: 'docs', pg: savedPg }); }}>
            Open saved doc →
          </button>
        )}
        <div className="hn-sec">
          <h3>Live transcript ({c.transcript.length})</h3>
          {c.transcript.length ? (
            <div className="hn-tr">
              {c.transcript.map((line, i) => (
                <p key={i}><strong>{s.first(line.who)}</strong> <small className="num">{clock(line.at)}</small><br />{line.text}</p>
              ))}
            </div>
          ) : <p className="hn-empty">Turn on <strong>Captions (CC)</strong> below to capture a live speaker transcript automatically.</p>}
        </div>
        <div className="hn-sec hn-bot">
          <h3>Meeting Notes Bots</h3>
          {botsEnabled ? (
            <>
              <p className="hn-empty">Share this companion link with Otter, Fireflies, Fathom, or your team notetaker.</p>
              <div className="hn-bot-row">
                <input className="inp" readOnly value={guestLink || 'Generating link…'} />
                <button type="button" className="btn" disabled={!guestLink} onClick={() => navigator.clipboard?.writeText(guestLink).then(() => s.say('Notetaker link copied'))}>Copy</button>
              </div>
            </>
          ) : (
            <p className="hn-empty">Enable external meeting notes bots in <strong>Integrations</strong> to generate a companion join link.</p>
          )}
        </div>
      </div>
    </aside>
  );
}

export default function Holler() {
  const s = useStore(), c = s.call, g = s.groups[c.group], box = useRef(null), scrRef = useRef(null), pttRef = useRef(false);
  const [set, setSet] = useState(false), [burst, setBurst] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false), [moreSettings, setMoreSettings] = useState(false);
  const [expanded, setExpanded] = useState(false), [hideSelf, setHideSelf] = useState(false), [ptt, setPtt] = useState(false);
  const [layout, setLayout] = useState('grid'); // grid | spotlight
  const [pinned, setPinned] = useState(null);
  const closeMore = () => { setMoreOpen(false); setMoreSettings(false); };
  const close = () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); setExpanded(false); closeMore(); c.full = false; s.bump(); s.readSoon(); };
  const beside = (x) => { closeMore(); c.side = c.side === x ? null : x; if (c.side === 'chat' && s.notice?.g === c.group) s.notice = null; s.bump(); };
  const hide = () => { c.side = null; s.bump(); box.current?.querySelector('.cht')?.focus(); };
  const copyJoin = () => {
    const url = `${window.location.origin}${routeUrl({ g: g.id })}`;
    navigator.clipboard?.writeText(url).then(() => s.say('Holler link copied'));
  };
  useEffect(() => {
    c.onRemoteReact = (emoji, from) => {
      setBurst({ emoji, who: from === s.me ? '' : s.first(from), k: Date.now() });
      setTimeout(() => setBurst((b) => (b && Date.now() - b.k >= 1000 ? null : b)), 1100);
    };
    return () => { c.onRemoteReact = null; };
  }, [c, s]);
  const toggleFull = () => {
    if (expanded || document.fullscreenElement) {
      if (document.fullscreenElement) document.exitFullscreen?.catch(() => {});
      setExpanded(false);
    } else {
      setExpanded(true);
      const el = scrRef.current;
      (el?.requestFullscreen || el?.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
    }
  };
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setExpanded(false); };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const sharer = c.sharer;
  useEffect(() => {
    if (!sharer) {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      setExpanded(false); setHideSelf(false);
    }
  }, [sharer]);
  useEffect(() => {
    const typing = (el) => !!el?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]');
    const endPtt = () => { if (!pttRef.current) return; pttRef.current = false; setPtt(false); c.setMic(false); };
    const onDown = (e) => {
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      if (pttRef.current) { e.preventDefault(); return; }
      if (!c.mic) { e.preventDefault(); if (e.target?.tagName === 'BUTTON') e.target.blur?.(); pttRef.current = true; setPtt(true); c.setMic(true); }
    };
    const onUp = (e) => { if (e.code !== 'Space' || !pttRef.current) return; e.preventDefault(); endPtt(); };
    document.addEventListener('keydown', onDown, true);
    document.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', endPtt);
    return () => { document.removeEventListener('keydown', onDown, true); document.removeEventListener('keyup', onUp, true); window.removeEventListener('blur', endPtt); endPtt(); };
  }, [c]);
  useEffect(() => {
    box.current?.querySelector('.mic')?.focus({ preventScroll: true });
    const k = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (moreOpen) { e.preventDefault(); closeMore(); return; }
      if (expanded) { e.preventDefault(); toggleFull(); return; }
      if (c.side === 'chat') hide(); else close();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [expanded, moreOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g) return null;
  const here = c.here, alone = here.length < 2, dm = g.kind === 'dm';
  const dmOther = dm ? s.other(g) : null;
  const isSelfDm = dm && dmOther?.e === s.me;
  const titleDesktop = dm ? (isSelfDm ? 'Personal Holler' : `Holler with ${s.first(dmOther.e)}`) : `Holler in ${g.name}`;
  const titleMobile = dm ? (isSelfDm ? 'Personal Holler' : dmOther.name) : g.name;
  const callingList = c.asked.length ? c.asked : (dm && !isSelfDm && dmOther ? [dmOther.e] : []);
  const hasGroupRest = !dm && g.who.some((w) => w.e !== s.me && s.person(w.e).active);
  const moreActive = c.hand || c.captionsOn || c.recording || c.sharing || c.side === 'notes';
  const myShare = sharer === s.me, screen = sharer && c.stream(sharer, 'screen');
  const activeHands = here.filter((e) => c.handUp(e)).length;
  const spotlightEmail = (pinned && here.includes(pinned)) ? pinned : (layout === 'spotlight' ? (c.talk && here.includes(c.talk) ? c.talk : here[0]) : null);
  const isSpotlight = !sharer && !!spotlightEmail && here.length > 1;
  const liveCaps = (c.captions || []).filter((cap) => Date.now() - cap.ts < 8000);
  const ctl = (f, ic, t, on, cls) => <button type="button" className={cx('hc', cls)} aria-pressed={on ?? undefined} onClick={f}><Icon n={ic} /><span>{t}</span></button>;
  return (
    <section className={cx('hscr', expanded && 'scr-full')} role="dialog" aria-modal="true" aria-labelledby="holT" ref={box}>
      <header>
        <div className="t">
          <div className="ht-row">
            <h1 className="trunc" id="holT">
              <span className="h-title-d">{titleDesktop}</span>
              <span className="h-title-m">{titleMobile}</span>
            </h1>
            {myShare && <span className="h-pres"><i aria-hidden="true" />Presenting</span>}
            {c.anyRecording() && <span className="h-rec-pill"><i aria-hidden="true" />REC {c.recording ? <CallClock since={c.recFrom} /> : ''}</span>}
            {activeHands > 0 && <span className="h-hands-pill"><Icon n="hand-waving" />{activeHands}</span>}
          </div>
          <p><CallClock />{c.by && <span>Started by {s.first(c.by)}</span>}</p>
        </div>
        <button type="button" className={cx('btn h-ppl-pill', c.side === 'people' && 'on')} aria-label={`People in this Holler (${here.length})`} onClick={() => beside('people')}>
          <Icon n="users-three" /><span className="num">{here.length}</span>
        </button>
        <button type="button" className={cx('btn h-lay-btn', isSpotlight && 'on')} onClick={() => { if (isSpotlight) { setPinned(null); setLayout('grid'); } else setLayout('spotlight'); }}>
          <Icon n="layout" /><span className="lab">{isSpotlight ? 'Grid' : 'Spotlight'}</span>
        </button>
        {myShare && <button type="button" className="btn orange" onClick={() => c.toggleShare()}>Stop presenting</button>}
        <button type="button" className="btn copy-hol" onClick={copyJoin}><Icon n="link" /><span className="lab">Copy link</span></button>
        <button type="button" className="btn h-back-btn" aria-label="Back to workspace" onClick={close}><Icon n="caret-left" /><span className="lab">Back to workspace</span></button>
      </header>
      <div className={cx('hb', !expanded && (c.side === 'people' || c.side === 'notes') && 'with', !expanded && c.side === 'chat' && 'chat')}>
        <div className={cx('stage', sharer && 'sharing', isSpotlight && 'is-spot', here.some((e) => c.stream(e, 'cam')) && 'cams')} data-n={Math.min(here.length + (alone && !sharer ? 1 : 0), 9)}>
          {c.audioBlocked && <div className="haudio-bar" role="alert"><span>Your browser paused sound from someone who just joined.</span><button type="button" className="btn orange" onClick={() => c.unlockAudio()}>Enable sound</button></div>}
          {sharer && (screen && !(myShare && hideSelf) ? (
            <div ref={scrRef} className={cx('scr on', myShare && 'mine')} onDoubleClick={toggleFull}>
              <Video stream={screen} className="fit" />
              <div className="scr-bar">
                <p className={cx('scrn', myShare && 'live')}>{myShare && <i aria-hidden="true" />}{myShare ? 'You are presenting your screen' : `${s.first(sharer)} is presenting`}</p>
                <div className="scr-acts">
                  {myShare && <button type="button" className="btn" onClick={() => setHideSelf(true)}>Hide preview</button>}
                  {myShare && <button type="button" className="btn orange" onClick={() => c.toggleShare()}>Stop presenting</button>}
                  <button type="button" className="btn scr-fs" aria-label={expanded ? 'Exit full screen' : 'Full screen'} onClick={toggleFull}>
                    <Icon n={expanded ? 'arrows-in' : 'arrows-out'} /><span>{expanded ? 'Exit full screen' : 'Full screen'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div ref={scrRef} className={cx('scr', myShare && 'mine')}>
              <div className="scr-empty">
                <Icon n="monitor-arrow-up" />
                <strong>{myShare ? 'You are presenting your screen' : `${s.first(sharer)} is starting to share`}</strong>
                <p>{myShare ? 'Everyone in this Holler can see what you’re sharing.' : 'It will show here in a moment.'}</p>
                {myShare && <div className="scr-empty-acts">{screen && <button type="button" className="btn" onClick={() => setHideSelf(false)}>Show preview</button>}<button type="button" className="btn orange" onClick={() => c.toggleShare()}>Stop presenting</button></div>}
              </div>
            </div>
          ))}
          {isSpotlight ? (
            <div className="h-spot-wrap">
              <div className="h-spot-main"><Tile e={spotlightEmail} g={g} pinned={pinned === spotlightEmail} onPin={setPinned} /></div>
              <div className="h-spot-strip">{here.filter((e) => e !== spotlightEmail).map((e) => <Tile key={e} e={e} g={g} pinned={pinned === e} onPin={setPinned} />)}</div>
            </div>
          ) : (
            <div className="tiles">
              {here.map((e) => <Tile key={e} e={e} g={g} pinned={pinned === e} onPin={setPinned} />)}
              {alone && !sharer && (
                <div className="tile wait">
                  <div className="h-wait-card">
                    {callingList.length > 0 ? (
                      <>
                        {callingList.length === 1 ? (
                          <div className="ring-av-wrap is-ringing">
                            <span className="ring-wave" aria-hidden="true" />
                            <span className="ring-wave w2" aria-hidden="true" />
                            <Av p={s.person(callingList[0])} size={56} status={false} />
                          </div>
                        ) : (
                          <Faces who={callingList.slice(0, 4).map((e) => s.person(e))} size={42} />
                        )}
                        <strong>Calling {list(callingList.map((e) => s.first(e)))}…</strong>
                        <p>Ringing their workspace</p>
                        <div className="h-wait-acts">
                          {dm && !isSelfDm && dmOther ? (
                            <>
                              <button type="button" className="btn" onClick={() => c.ask(dmOther.e)}><Icon n="bell" /><span>Ring again</span></button>
                              <button type="button" className="btn" onClick={() => beside('people')}><Icon n="users-three" /><span>Add people</span></button>
                            </>
                          ) : (
                            <button type="button" className="btn" onClick={() => beside('people')}><Icon n="users-three" /><span>People</span></button>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="h-wait-ic" aria-hidden="true"><Icon n="headphones" /></div>
                        <strong>{isSelfDm ? 'Just you in this Holler' : 'Waiting for teammates'}</strong>
                        <p>{isSelfDm ? 'Invite anyone from Vernacular to join.' : 'Ring the group or invite teammates in.'}</p>
                        <div className="h-wait-acts">
                          {hasGroupRest && (
                            <button type="button" className="btn orange" onClick={() => s.ringAllInHoller(g.id)}><Icon n="bell" /><span>Ring everyone</span></button>
                          )}
                          <button type="button" className="btn" onClick={() => beside('people')}><Icon n="users-three" /><span>Add people</span></button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          {liveCaps.length > 0 && (
            <div className="h-caps" role="status" aria-live="polite">
              {liveCaps.map((cap, i) => <div key={i}><strong>{s.first(cap.from)}</strong><span>{cap.text}</span></div>)}
            </div>
          )}
          {burst && <span key={burst.k} className="h-burst" aria-hidden="true">{burst.emoji}{burst.who && <small>{burst.who}</small>}</span>}
        </div>
        {!expanded && c.side === 'chat' && <Beside g={g} onLeave={close} onClose={hide} />}
        {!expanded && c.side === 'notes' && <NotesDrawer g={g} onClose={() => beside('notes')} />}
        {!expanded && c.side === 'people' && <PeopleDrawer g={g} pinned={pinned} onPin={setPinned} onClose={() => beside('people')} />}
      </div>
      {moreOpen && (
        <>
          <div className="h-sheet-scrim" onClick={closeMore} aria-hidden="true" />
          <div className="h-more-sheet" role="dialog" aria-label={moreSettings ? 'Audio & camera' : 'More call controls'}>
            <span className="h-sheet-grab" aria-hidden="true" />
            <div className="h-more-hd">
              {moreSettings && (
                <button type="button" className="h-more-back" aria-label="Back to call tools" onClick={() => setMoreSettings(false)}>
                  <Icon n="caret-left" />
                </button>
              )}
              <strong>{moreSettings ? 'Audio & camera' : 'Call tools'}</strong>
              <button type="button" className="x" aria-label="Close" onClick={closeMore}><Icon n="x" /></button>
            </div>
            {moreSettings ? (
              <Settings inline onClose={closeMore} />
            ) : (
              <>
                <div className="h-more-reacts" role="group" aria-label="Quick reactions">
                  {['👍', '🔥', '👏'].map((e) => (
                    <button key={e} type="button" className="h-more-react" aria-label={`React ${e}`} onClick={() => { c.sendReact(e); closeMore(); }}>{e}</button>
                  ))}
                </div>
                <div className="h-more-grid">
                  <button type="button" className={cx('h-more-tile', c.hand && 'on-ac')} onClick={() => { c.toggleHand(); closeMore(); }}>
                    <Icon n="hand-waving" /><span>{c.hand ? 'Lower hand' : 'Raise hand'}</span>
                  </button>
                  <button type="button" className={cx('h-more-tile', c.captionsOn && 'on-ac')} onClick={() => { c.toggleCaptions(); closeMore(); }}>
                    <Icon n="closed-captioning" /><span>Captions</span>
                  </button>
                  <button type="button" className={cx('h-more-tile', c.recording && 'on-rec')} onClick={() => { c.toggleRecording(); closeMore(); }}>
                    <Icon n="record" /><span>{c.recording ? 'Stop rec' : 'Record'}</span>
                  </button>
                  <button type="button" className={cx('h-more-tile', c.side === 'notes' && 'on')} onClick={() => beside('notes')}>
                    <Icon n="note-pencil" /><span>Notes</span>
                  </button>
                  <button type="button" className={cx('h-more-tile', c.side === 'people' && 'on')} onClick={() => beside('people')}>
                    <Icon n="users-three" /><span>People ({here.length})</span>
                  </button>
                  <button type="button" className={cx('h-more-tile', isSpotlight && 'on')} onClick={() => { if (isSpotlight) { setPinned(null); setLayout('grid'); } else setLayout('spotlight'); closeMore(); }}>
                    <Icon n="layout" /><span>{isSpotlight ? 'Grid' : 'Spotlight'}</span>
                  </button>
                  <button type="button" className="h-more-tile" onClick={() => { copyJoin(); closeMore(); }}>
                    <Icon n="link" /><span>Copy link</span>
                  </button>
                  {navigator.mediaDevices?.getDisplayMedia && (
                    <button type="button" className={cx('h-more-tile', c.sharing && 'on-ac')} onClick={() => { c.toggleShare(); closeMore(); }}>
                      <Icon n="monitor-arrow-up" /><span>{c.sharing ? 'Stop share' : 'Share'}</span>
                    </button>
                  )}
                  <button type="button" className="h-more-tile" onClick={() => setMoreSettings(true)}>
                    <Icon n="gear-six" /><span>Audio & cam</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </>
      )}
      <footer>
        {(ptt || !c.mic) && (
          <div className={cx('hptt', ptt && 'live')} role="status" aria-live="polite">
            {ptt ? <><i aria-hidden="true" />Talking — release <kbd>Space</kbd> to mute</> : <>Hold <kbd>Space</kbd> to talk</>}
          </div>
        )}
        <div className="hdock">
          {ctl(() => c.toggleMic(), c.mic ? 'microphone' : 'microphone-slash', c.mic ? 'Mute' : 'Unmute', !c.mic, 'mic')}
          {ctl(() => c.toggleCam(), c.camOn ? 'video-camera' : 'video-camera-slash', c.camOn ? 'Stop' : 'Camera', c.camOn, 'cam')}
          {navigator.mediaDevices?.getDisplayMedia && ctl(() => c.toggleShare(), 'monitor-arrow-up', c.sharing ? 'Stop' : 'Share', c.sharing, 'shr')}
          {ctl(() => c.toggleHand(), 'hand-waving', c.hand ? 'Lower' : 'Hand', c.hand, 'hnd')}
          {ctl(() => c.toggleCaptions(), 'closed-captioning', 'CC', c.captionsOn, 'cc')}
          {ctl(() => c.toggleRecording(), 'record', c.recording ? 'Stop rec' : 'Record', c.recording, 'hrec')}
          <span className="hsep" aria-hidden="true" />
          <div className="hreacts" role="group" aria-label="Quick reactions">
            {['👍', '🔥', '👏'].map((e) => <button key={e} type="button" className="hc hre" aria-label={`React ${e}`} onClick={() => c.sendReact(e)}>{e}</button>)}
          </div>
          <span className="hsep" aria-hidden="true" />
          {ctl(() => beside('chat'), 'chat-teardrop-text', <>Chat{g.unread > 0 && c.side !== 'chat' && <b className="num" aria-label={`, ${g.unread} new`}>{g.unread}</b>}</>, c.side === 'chat', 'cht')}
          {ctl(() => beside('notes'), 'note-pencil', 'Notes', c.side === 'notes', 'nts')}
          {ctl(() => beside('people'), 'users-three', 'People', c.side === 'people', 'ppl')}
          {ctl(() => setSet(!set), 'gear-six', 'Settings', set, 'set')}
          <button
            type="button"
            className={cx('hc hmore', moreOpen && 'on')}
            aria-expanded={moreOpen}
            aria-label="More call controls"
            onClick={() => { setMoreSettings(false); setMoreOpen((v) => !v); }}
          >
            <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
              <circle cx="60" cy="128" r="18" />
              <circle cx="128" cy="128" r="18" />
              <circle cx="196" cy="128" r="18" />
            </svg>
            <span>More</span>
            {moreActive && <i className="hm-dot" aria-hidden="true" />}
          </button>
          {ctl(() => c.leave(), 'phone-disconnect', 'Leave', null, 'lv')}
        </div>
        {set && <Settings onClose={() => setTimeout(() => setSet(false))} />}
      </footer>
    </section>
  );
}

export function CallBar({ g }) {
  const s = useStore(), c = s.call, mine = c.group && s.groups[c.group];
  if (mine) {
    const L = c.here.slice(1), names = L.map((e) => s.first(e));
    return <div className="call"><Faces who={c.here.slice(0, 4).map((e) => s.person(e))} /><p className="sh">{c.sharing ? 'Presenting' : c.recording ? 'Recording' : 'Hollering'}</p><p className="lg">{L.length ? `${some(['You', ...names], 4)} are hollering` : 'You are hollering'} {mine.kind === 'dm' ? `with ${s.first(s.other(mine).e)}` : `in ${mine.name}`}</p>
      {c.recording && <span className="call-pres h-rec-txt"><i aria-hidden="true" />REC</span>}
      {c.sharing && <span className="call-pres"><i aria-hidden="true" />Presenting</span>}
      {c.sharing && <button type="button" className="btn orange" onClick={() => c.toggleShare()}>Stop</button>}
      <button type="button" className="btn cm" aria-pressed={!c.mic} aria-label={`${c.mic ? 'Mute' : 'Unmute'} yourself`} title={c.mic ? 'Mute' : 'Unmute'} onClick={() => c.toggleMic()}><Icon n={c.mic ? 'microphone' : 'microphone-slash'} /></button>
      {c.camOn && <button type="button" className="btn cm" aria-pressed="true" aria-label="Stop your camera" title="Stop your camera" onClick={() => c.toggleCam()}><Icon n="video-camera" /></button>}
      <button type="button" className="btn" onClick={() => { c.full = true; s.bump(); }}>Open</button><button type="button" className="btn" onClick={() => c.leave()}>Leave</button></div>;
  }
  const live = g && s.hollers[g.id];
  if (!live?.length) return null;
  const who = live.map((x) => s.person(x.e));
  return <div className="call"><Faces who={who.slice(0, 4)} /><p>{some(who.map((p) => p.name.split(' ')[0]), 4)} {who.length > 1 ? 'are' : 'is'} hollering</p><button type="button" className="btn join-call" onClick={() => c.join(g)}>Join</button></div>;
}

export function Ringing({ onJoin }) {
  const s = useStore(), r = s.ring, g = s.groups[r.g] || r.group;
  const no = () => s.declineRing(r.g, true);
  if (!g) return null;
  const caller = s.person(r.by);
  const where = g.kind === 'dm' ? 'Just the two of you' : `In ${g.name}`;
  return (
    <Dialog className="ask ringing" aria-labelledby="ringT" onClose={no}>
      <form onSubmit={(e) => { e.preventDefault(); s.clearRing(); onJoin(g); }}>
        <header>
          <div className={cx('ring-av-wrap', !r.muted && 'is-ringing')}>
            <span className="ring-wave" aria-hidden="true" />
            <span className="ring-wave w2" aria-hidden="true" />
            <Av p={caller} size={56} status={false} />
          </div>
          <div className="ring-meta">
            <span className="ring-eyebrow"><i aria-hidden="true" />Incoming Holler</span>
            <h2 id="ringT">{caller.name} is hollering</h2>
            <p>{where}</p>
          </div>
        </header>
        <footer>
          <button
            type="button"
            className="btn ring-mute"
            disabled={!!r.muted}
            onClick={() => s.muteRing()}
          >
            <Icon n="bell" />
            <span>{r.muted ? 'Muted' : 'Mute'}</span>
          </button>
          <button type="button" className="btn" onClick={no}>Not now</button>
          <button className="btn orange"><Icon n="headphones" />Join Holler</button>
        </footer>
      </form>
    </Dialog>
  );
}
