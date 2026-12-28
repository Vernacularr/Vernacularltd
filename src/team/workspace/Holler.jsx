// The full Holler screen: who is talking, your controls, and who you can still call in. Also the strip above a chat, and an incoming call.
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Av, Dialog, Faces, Icon, Steps, colors, cx, list, secs, some, statusText, useAway, useStore } from './kit.jsx';
import Chat, { ThreadPanel } from './Chat.jsx';
import { Nav, routeUrl } from './nav.js';

function Video({ stream, mirror, className }) {
  const ref = useRef(null);
  useEffect(() => { const v = ref.current; if (v.srcObject !== stream) v.srcObject = stream; v.play().catch(() => {}); }, [stream]);
  return <video ref={ref} autoPlay muted playsInline className={cx(mirror && 'mir', className)} />;
}

function Tile({ e, g }) {
  const s = useStore(), c = s.call, me = e === s.me, p = s.person(e), q = c.muted(e), cam = c.stream(e, 'cam'), peer = c.peer(e), [bg, fg] = colors(p), pic = !cam && s.photo(p);
  const small = !me && c.stuck(e) ? 'Can’t connect, still trying' : !me && (!peer || (peer.conn !== 'connected' && peer.conn !== 'disconnected')) ? 'Connecting' : peer?.conn === 'disconnected' ? 'Reconnecting' : q ? 'Muted' : c.talk === e ? 'Talking' : s.role(g, e) || 'Listening';
  const talking = c.talk === e && !q;
  return (
    <div className={cx('tile', talking && 'talk', cam && 'live', (cam || pic) && 'media')} style={{ '--c': bg, '--t': fg, ...(pic && { backgroundImage: `url(${pic})` }) }}>
      {cam && <Video stream={cam} mirror={me && !c.back} />}
      {!cam && !pic && <span className="ini" aria-hidden="true">{p.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span>}
      <div className="tn"><div><strong className="trunc">{p.name}{me ? ' (you)' : ''}</strong><small className="trunc">{small}</small></div>
        {talking && <span className="tk-step" aria-hidden="true"><Steps /></span>}
        {me && cam && <button type="button" className="flip" aria-label="Switch between front and back camera" onClick={() => c.toggleCam(true)}><Icon n="camera-rotate" /></button>}
        {q ? <span className="mq"><Icon n="microphone-slash" label="Muted" /></span> : !me && <button type="button" aria-label={`Mute ${p.name}`} title={`Mute ${s.first(e)}`} onClick={() => c.mute(e)}><Icon n="microphone" /></button>}</div>
    </div>
  );
}

function Settings({ onClose }) {
  const s = useStore(), c = s.call, ref = useAway(true, onClose), [all, setAll] = useState([]);
  useEffect(() => { const f = () => navigator.mediaDevices.enumerateDevices().then(setAll); f(); navigator.mediaDevices.addEventListener?.('devicechange', f); return () => navigator.mediaDevices.removeEventListener?.('devicechange', f); }, []);
  const pick = (k, label, kind) => { const a = all.filter((d) => d.kind === kind && d.deviceId); return <label>{label}<select className="inp" value={c.devices[k]} onChange={(e) => c.pick(k, e.target.value)}>{!a.some((d) => d.deviceId === 'default') && <option value="">Default</option>}{a.map((d, i) => <option key={d.deviceId} value={d.deviceId === 'default' ? '' : d.deviceId}>{d.label || `${label} ${i + 1}`}</option>)}</select></label>; };
  return <div className="pop snd" ref={ref}>{pick('mic', 'Microphone', 'audioinput')}{'setSinkId' in HTMLMediaElement.prototype && pick('speaker', 'Speaker', 'audiooutput')}{pick('cam', 'Camera', 'videoinput')}<button type="button" className="btn snd-reset" onClick={() => { c.resetAudio(); onClose(); }}>Reset audio</button></div>;
}
export function CallClock() { const s = useStore(), [, t] = useState(0); useEffect(() => { const i = setInterval(() => t((x) => x + 1), 1000); return () => clearInterval(i); }, []); return <span className="num">{secs((Date.now() - s.call.from) / 1000)}</span>; }

// the group's own chat beside the call. Everything sent here stays in the group afterwards
function Beside({ g, onLeave, onClose }) {
  const nav = useContext(Nav), [thread, setThread] = useState(null);
  // threads open in here; anything else leads out of the call screen, and the call goes on
  const mine = useMemo(() => ({ ...nav, setPanel: (p) => setThread(p?.thread || null), ...Object.fromEntries(['go', 'home', 'person', 'message', 'reopen'].map((k) => [k, (...a) => { onLeave(); nav[k](...a); }])) }), [nav]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Nav.Provider value={mine}>
      <aside className="panel main hchat" aria-label="Chat">
        {thread ? <ThreadPanel key={thread} g={g} id={thread} /> : <><div className="phead"><h2>Chat</h2><button type="button" className="x" aria-label="Close chat" onClick={onClose}><Icon n="x" /></button></div><Chat g={g} inCall /></>}
      </aside>
    </Nav.Provider>
  );
}

export default function Holler() {
  const s = useStore(), c = s.call, g = s.groups[c.group], box = useRef(null), scrRef = useRef(null), pttRef = useRef(false);
  const [set, setSet] = useState(false), [burst, setBurst] = useState(null);
  const [expanded, setExpanded] = useState(false), [hideSelf, setHideSelf] = useState(false), [ptt, setPtt] = useState(false);
  const close = () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); setExpanded(false); c.full = false; s.bump(); s.readSoon(); };
  const beside = (x) => { c.side = c.side === x ? null : x; if (c.side === 'chat' && s.notice?.g === c.group) s.notice = null; s.bump(); };
  const hide = () => { c.side = null; s.bump(); box.current?.querySelector('.cht')?.focus(); };
  const copyJoin = () => {
    const url = `${window.location.origin}${routeUrl({ g: g.id })}`;
    navigator.clipboard?.writeText(url).then(() => s.say('Holler link copied'));
  };
  const pop = (emoji) => { setBurst({ emoji, k: Date.now() }); setTimeout(() => setBurst((b) => (b && Date.now() - b.k >= 1000 ? null : b)), 1050); };
  const toggleFull = () => {
    if (expanded || document.fullscreenElement) {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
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
      setExpanded(false);
      setHideSelf(false);
    }
  }, [sharer]);
  useEffect(() => {
    const typing = (el) => !!el?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]');
    const endPtt = () => {
      if (!pttRef.current) return;
      pttRef.current = false;
      setPtt(false);
      c.setMic(false);
    };
    const onDown = (e) => {
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      if (pttRef.current) { e.preventDefault(); return; }
      if (!c.mic) {
        e.preventDefault();
        if (e.target?.tagName === 'BUTTON') e.target.blur?.();
        pttRef.current = true;
        setPtt(true);
        c.setMic(true);
      }
    };
    const onUp = (e) => {
      if (e.code !== 'Space' || !pttRef.current) return;
      e.preventDefault();
      endPtt();
    };
    document.addEventListener('keydown', onDown, true);
    document.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', endPtt);
    return () => {
      document.removeEventListener('keydown', onDown, true);
      document.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', endPtt);
      endPtt();
    };
  }, [c]);
  useEffect(() => {
    box.current?.querySelector('.mic')?.focus({ preventScroll: true });
    const k = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (expanded) { e.preventDefault(); toggleFull(); return; }
      if (c.side === 'chat') hide(); else close();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g) return null;
  const here = c.here, rest = g.who.map((x) => s.person(x.e)).filter((p) => p.active && !here.includes(p.e)), alone = here.length < 2, dm = g.kind === 'dm';
  const myShare = sharer === s.me, screen = sharer && c.stream(sharer, 'screen');
  const ctl = (f, ic, t, on, cls) => <button type="button" className={cx('hc', cls)} aria-pressed={on ?? undefined} onClick={f}><Icon n={ic} /><span>{t}</span></button>;
  return (
    <section className={cx('hscr', expanded && 'scr-full')} role="dialog" aria-modal="true" aria-labelledby="holT" ref={box}>
      <header>
        <div className="t">
          <div className="ht-row">
            <h1 className="trunc" id="holT">{dm ? `Holler with ${s.first(s.other(g).e)}` : `Holler in ${g.name}`}</h1>
            {myShare && <span className="h-pres"><i aria-hidden="true" />Presenting</span>}
          </div>
          <p><CallClock />{c.by && <span>Started by {s.first(c.by)}</span>}</p>
        </div>
        {myShare && <button type="button" className="btn orange" onClick={() => c.toggleShare()}>Stop presenting</button>}
        <button type="button" className="btn copy-hol" onClick={copyJoin}><Icon n="link" /><span className="lab">Copy link</span></button>
        <button type="button" className="btn" onClick={close}><Icon n="caret-left" /><span>Back to workspace</span></button>
      </header>
      <div className={cx('hb', !expanded && c.side === 'people' && 'with', !expanded && c.side === 'chat' && 'chat')}>
        <div className={cx('stage', sharer && 'sharing', here.some((e) => c.stream(e, 'cam')) && 'cams')} data-n={Math.min(here.length + (alone && !sharer ? 1 : 0), 9)}>
          {c.audioBlocked && <div className="haudio-bar" role="alert"><span>Your browser paused sound from someone who just joined.</span><button type="button" className="btn orange" onClick={() => c.unlockAudio()}>Enable sound</button></div>}
          {sharer && (screen && !(myShare && hideSelf) ? (
            <div ref={scrRef} className={cx('scr on', myShare && 'mine')} onDoubleClick={toggleFull}>
              <Video stream={screen} className="fit" />
              <div className="scr-bar">
                <p className={cx('scrn', myShare && 'live')}>
                  {myShare && <i aria-hidden="true" />}
                  {myShare ? 'You are presenting your screen' : `${s.first(sharer)} is presenting`}
                </p>
                <div className="scr-acts">
                  {myShare && <button type="button" className="btn" onClick={() => setHideSelf(true)}>Hide preview</button>}
                  {myShare && <button type="button" className="btn orange" onClick={() => c.toggleShare()}>Stop presenting</button>}
                  <button type="button" className="btn scr-fs" aria-label={expanded ? 'Exit full screen' : 'Full screen'} title={expanded ? 'Exit full screen' : 'Full screen'} onClick={toggleFull}>
                    <Icon n={expanded ? 'arrows-in' : 'arrows-out'} />
                    <span>{expanded ? 'Exit full screen' : 'Full screen'}</span>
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
                {myShare && (
                  <div className="scr-empty-acts">
                    {screen && <button type="button" className="btn" onClick={() => setHideSelf(false)}>Show preview</button>}
                    <button type="button" className="btn orange" onClick={() => c.toggleShare()}>Stop presenting</button>
                  </div>
                )}
              </div>
            </div>
          ))}
          <div className="tiles">{here.map((e) => <Tile key={e} e={e} g={g} />)}{alone && !sharer && <div className="tile wait"><p>{c.asked.length || dm ? `${c.asked.length ? `Calling ${list(c.asked.map((e) => s.first(e)))}` : `Calling ${s.first(s.other(g).e)}`}` : 'Nobody else is here yet. Call someone in.'}</p></div>}</div>
          {burst && <span key={burst.k} className="h-burst" aria-hidden="true">{burst.emoji}</span>}
        </div>
        {!expanded && c.side === 'chat' && <Beside g={g} onLeave={close} onClose={hide} />}
        {!expanded && c.side === 'people' && <aside className="who-in" aria-label="Call someone in"><div className="ah"><h2>Call someone in</h2><button type="button" className="x" aria-label="Close list" onClick={() => beside('people')}><Icon n="x" /></button></div><p className="who-note">Anyone you call is alerted right away and emailed if they haven’t joined in 2 minutes.</p>{rest.length ? rest.map((p) => <div className="cp" key={p.e}><Av p={p} /><div><strong className="trunc">{p.name}</strong><small className="trunc">{statusText(p)}</small></div>{c.asked.includes(p.e) ? <span className="cal">Calling</span> : <button type="button" className="btn" aria-label={`Call ${p.name}`} onClick={() => c.ask(p.e)}>Call</button>}</div>) : <p>Everyone in this group is here.</p>}</aside>}
      </div>
      <footer>
        {(ptt || !c.mic) && (
          <div className={cx('hptt', ptt && 'live')} role="status" aria-live="polite">
            {ptt ? <><i aria-hidden="true" />Talking — release <kbd>Space</kbd> to mute</> : <>Hold <kbd>Space</kbd> to talk</>}
          </div>
        )}
        <div className="hdock">
          {ctl(() => c.toggleMic(), c.mic ? 'microphone' : 'microphone-slash', c.mic ? 'Mute' : 'Unmute', !c.mic, 'mic')}
          {ctl(() => c.toggleCam(), c.camOn ? 'video-camera' : 'video-camera-slash', c.camOn ? 'Stop camera' : 'Camera', c.camOn, 'cam')}
          {navigator.mediaDevices?.getDisplayMedia && ctl(() => c.toggleShare(), 'monitor-arrow-up', c.sharing ? 'Stop sharing' : 'Share screen', c.sharing, 'shr')}
          <span className="hsep" aria-hidden="true" />
          <div className="hreacts" role="group" aria-label="Quick reactions">
            {['👍', '🔥', '👏'].map((e) => <button key={e} type="button" className="hc hre" aria-label={`React ${e}`} onClick={() => pop(e)}>{e}</button>)}
          </div>
          <span className="hsep" aria-hidden="true" />
          {ctl(() => beside('chat'), 'chat-teardrop-text', <>Chat{g.unread > 0 && c.side !== 'chat' && <b className="num" aria-label={`, ${g.unread} new`}>{g.unread}</b>}</>, c.side === 'chat', 'cht')}
          {!dm && ctl(() => beside('people'), 'users-three', 'People', c.side === 'people')}
          {ctl(() => setSet(!set), 'gear-six', 'Settings', set, 'set')}
          {ctl(() => c.leave(), 'phone-disconnect', 'Leave', null, 'lv')}
        </div>
        {set && <Settings onClose={() => setTimeout(() => setSet(false))} />}
      </footer>
    </section>
  );
}

// the strip above a chat: my own Holler wherever I am, or the one going on in this group
export function CallBar({ g }) {
  const s = useStore(), c = s.call, mine = c.group && s.groups[c.group];
  if (mine) {
    const L = c.here.slice(1), names = L.map((e) => s.first(e));
    return <div className="call"><Faces who={c.here.slice(0, 4).map((e) => s.person(e))} /><p className="sh">{c.sharing ? 'Presenting' : 'Hollering'}</p><p className="lg">{L.length ? `${some(['You', ...names], 4)} are hollering` : 'You are hollering'} {mine.kind === 'dm' ? `with ${s.first(s.other(mine).e)}` : `in ${mine.name}`}</p>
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

// two soft notes, like a doorbell, until it is answered
function useRinging() {
  useEffect(() => {
    let ctx; try { ctx = new AudioContext(); } catch { return undefined; }
    const note = (f, t) => { const o = ctx.createOscillator(), v = ctx.createGain(); o.frequency.value = f; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(0.12, t + 0.02); v.gain.exponentialRampToValueAtTime(0.001, t + 0.5); o.connect(v).connect(ctx.destination); o.start(t); o.stop(t + 0.55); };
    const ring = () => { if (ctx.state === 'running') { note(659, ctx.currentTime); note(523, ctx.currentTime + 0.28); } };
    ring(); const i = setInterval(ring, 2400);
    return () => { clearInterval(i); ctx.close().catch(() => {}); };
  }, []);
}
export function Ringing({ onJoin }) {
  const s = useStore(), r = s.ring, g = s.groups[r.g];
  useRinging();
  const no = () => { s.ring = null; s.bump(); };
  if (!g) return null;
  return <Dialog className="ask ringing" aria-labelledby="ringT" onClose={no}><form onSubmit={(e) => { e.preventDefault(); s.ring = null; onJoin(g); }}><header><Av p={s.person(r.by)} size={52} status={false} /><div><h2 id="ringT">{s.first(r.by)} is hollering</h2><p>{g.kind === 'dm' ? 'Just the two of you' : `In ${g.name}`}</p></div></header><footer><button type="button" className="btn" onClick={no}>Not now</button><button className="btn dark"><Icon n="headphones" />Join</button></footer></form></Dialog>;
}
