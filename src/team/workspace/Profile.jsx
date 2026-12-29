// Your own profile page, and someone else's beside the chat.
import { useContext, useEffect, useRef, useState } from 'react';
import { Big, Dialog, Icon, ROLES, Steps, cx, dot, statusText, useStore } from './kit.jsx';
import { Nav } from './nav.js';
import { Err, useProblems } from './Group.jsx';
import { useWsTheme } from './theme.js';
import { alertState, chime, setSoundPref, showDesktopNotification, soundPref, turnOff, turnOn } from './alerts.js';

const STAGE = 280;
const OUT = 640;
const MAX_PHOTO_CHARS = 240000;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function bounds(img, zoom, rot, size = STAGE) {
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const swap = rot % 180 !== 0;
  const rw = swap ? nh : nw, rh = swap ? nw : nh;
  const scale = Math.max(size / rw, size / rh) * zoom;
  return {
    maxX: Math.max(0, (rw * scale - size) / 2),
    maxY: Math.max(0, (rh * scale - size) / 2),
    scale,
  };
}

function drawCrop(ctx, size, img, { ox, oy, zoom, rot }) {
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const { scale } = bounds(img, zoom, rot, size);
  const ratio = size / STAGE;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#171715';
  ctx.fillRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2 + ox * ratio, size / 2 + oy * ratio);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(img, -(nw * scale) / 2, -(nh * scale) / 2, nw * scale, nh * scale);
  ctx.restore();
}

function exportCrop(img, crop) {
  const c = document.createElement('canvas');
  c.width = c.height = OUT;
  const g = c.getContext('2d');
  drawCrop(g, OUT, img, crop);
  // Prefer crisp WebP when supported, falling back to high-quality JPEG
  for (const mime of ['image/webp', 'image/jpeg']) {
    const test = c.toDataURL(mime, 0.92);
    if (!test.startsWith(`data:${mime};base64,`)) continue;
    if (test.length < MAX_PHOTO_CHARS) return test;
    for (const q of [0.88, 0.82, 0.75, 0.68]) {
      const d = c.toDataURL(mime, q);
      if (d.length < MAX_PHOTO_CHARS) return d;
    }
  }
  throw new Error('too big');
}

function PhotoEditor({ src, onApply, onClose }) {
  const canvasRef = useRef(null);
  const drag = useRef(null);
  const [img, setImg] = useState(null);
  const [err, setErr] = useState('');
  const [crop, setCrop] = useState({ ox: 0, oy: 0, zoom: 1, rot: 0 });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let alive = true;
    const im = new Image();
    im.onload = () => {
      if (!alive) return;
      // gently bias initial portrait crop slightly upward toward the face
      const b = bounds(im, 1, 0, STAGE);
      setImg(im);
      setCrop({ ox: 0, oy: clamp(b.maxY * 0.25, -b.maxY, b.maxY), zoom: 1, rot: 0 });
    };
    im.onerror = () => { if (alive) setErr('That file would not open as a picture. Try a JPG or PNG.'); };
    im.src = src;
    return () => { alive = false; };
  }, [src]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !img) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = STAGE * dpr;
    c.height = STAGE * dpr;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawCrop(g, STAGE, img, crop);
  }, [img, crop]);

  const updateCrop = (fn) => setCrop((cur) => {
    const next = fn(cur);
    if (!img) return next;
    const b = bounds(img, next.zoom, next.rot, STAGE);
    return { ...next, ox: clamp(next.ox, -b.maxX, b.maxX), oy: clamp(next.oy, -b.maxY, b.maxY) };
  });

  const onDown = (e) => {
    if (!img) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: crop.ox, oy: crop.oy };
    setDragging(true);
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d || !img) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    updateCrop((cur) => ({ ...cur, ox: d.ox + dx, oy: d.oy + dy }));
  };
  const onUp = () => { drag.current = null; setDragging(false); };
  const onWheel = (e) => {
    if (!img) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.12 : -0.12;
    updateCrop((cur) => ({ ...cur, zoom: clamp(+(cur.zoom + step).toFixed(2), 1, 3) }));
  };

  const apply = (e) => {
    e.preventDefault();
    if (!img) return;
    try {
      onApply(exportCrop(img, crop));
    } catch {
      setErr('That image could not be saved. Try another JPG or PNG.');
    }
  };

  return (
    <Dialog className="ask ph-ed" aria-labelledby="phedT" onClose={onClose}>
      <form onSubmit={apply}>
        <div className="phed-head">
          <div>
            <h2 id="phedT">Edit profile photo</h2>
            <p>Drag to position, zoom in, or rotate before saving.</p>
          </div>
          <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
        </div>
        <div className="phed-body">
          {err ? (
            <p className="err" role="alert">{err}</p>
          ) : (
            <>
              <div className={cx('phed-stage', dragging && 'drag')} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
                <canvas ref={canvasRef} style={{ width: STAGE, height: STAGE }} aria-label="Profile photo crop preview" />
                <div className="phed-grid" aria-hidden="true"><span /><span /><span /><span /></div>
              </div>
              <div className="phed-ctrls">
                <label className="phed-zoom">
                  <span>Zoom</span>
                  <input type="range" min="1" max="3" step="0.02" value={crop.zoom} onChange={(e) => updateCrop((cur) => ({ ...cur, zoom: parseFloat(e.target.value) }))} />
                  <small className="num">{Math.round(crop.zoom * 100)}%</small>
                </label>
                <div className="phed-tools">
                  <button type="button" className="btn" onClick={() => updateCrop((cur) => ({ ...cur, rot: (cur.rot + 90) % 360 }))}><Icon n="arrow-clockwise" />Rotate 90°</button>
                  <button type="button" className="btn" onClick={() => setCrop({ ox: 0, oy: 0, zoom: 1, rot: 0 })}>Reset</button>
                </div>
              </div>
            </>
          )}
        </div>
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn dark" disabled={!img || !!err}>Use photo</button>
        </footer>
      </form>
    </Dialog>
  );
}

export default function Me() {
  const s = useStore(), nav = useContext(Nav), p = s.mine;
  const { pref: themePref, system: sysTheme, setPref: setTheme } = useWsTheme();
  const [snd, setSnd] = useState(() => soundPref());
  const [alSt, setAlSt] = useState(alertState);
  const patchSnd = (patch, previewKind) => {
    const next = setSoundPref(patch);
    setSnd(next);
    if (previewKind) chime(previewKind, { force: true });
  };
  const toggleDesk = async () => {
    if (alSt === 'on') await turnOff(s);
    else await turnOn(s);
    setAlSt(alertState());
  };
  const testDesk = async () => {
    if (alSt !== 'on') {
      const ok = await turnOn(s);
      setAlSt(alertState());
      if (!ok) return;
    }
    showDesktopNotification({
      title: 'Vernacular Workspace',
      body: 'Desktop notifications are working on this device.',
      tag: 'vws-test',
      force: true,
    });
    chime('message', { force: true });
  };
  const groups = s.shared(s.me).filter((g) => !g.auto && !s.joining(g));
  const was = () => ({ name: p.name, job: p.job, phone: p.phone, about: p.about, photo: s.photo(p) || '', roles: Object.fromEntries(groups.map((g) => [g.id, s.role(g, s.me)])) });
  const [f, set] = useState(was), [busy, setBusy] = useState(false), [pic, setPic] = useState('');
  const [editSrc, setEditSrc] = useState(null);
  const rawUrl = useRef(null);
  const { bad, form, clear, check } = useProblems();
  const put = (k, v) => { set((x) => ({ ...x, [k]: v })); clear(k); };
  const old = was(), changed = ['name', 'job', 'phone', 'about', 'photo'].some((k) => f[k].trim() !== old[k]) || groups.some((g) => (f.roles[g.id] ?? '').trim() !== old.roles[g.id]);
  const first = !p.job;
  useEffect(() => () => { if (rawUrl.current) URL.revokeObjectURL(rawUrl.current); }, []);
  const choose = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setPic('That file would not open as a picture. Try a JPG or PNG.'); return; }
    if (rawUrl.current) URL.revokeObjectURL(rawUrl.current);
    rawUrl.current = URL.createObjectURL(file);
    setPic('');
    setEditSrc(rawUrl.current);
  };
  const save = async (e) => {
    e.preventDefault();
    if (!check({ name: f.name.trim() ? '' : 'Enter your name.', job: f.job.trim() ? '' : 'Enter your job title.', phone: !f.phone.trim() || /^[+\d][\d\s-]{6,}$/.test(f.phone.trim()) ? '' : 'Use numbers only, like 0803 000 0000.' })) return;
    setBusy(true);
    const roles = Object.fromEntries(groups.filter((g) => f.roles[g.id]?.trim() && f.roles[g.id].trim() !== old.roles[g.id]).map((g) => [g.id, f.roles[g.id]]));
    const ok = await s.run(s.rpc('ws_profile', { p: { name: f.name, job: f.job, phone: f.phone, about: f.about, photo: f.photo, roles } }).then(() => s.boot()).then(() => s.loadPhotos()).then(() => true));
    setBusy(false);
    if (ok) { s.say('Profile saved'); if (first) nav.home(); }
  };
  const field = (k, label, max, x) => <div className="fld"><label htmlFor={`p-${k}`}>{label}</label><input className="inp" id={`p-${k}`} value={f[k]} maxLength={max} autoComplete="off" onChange={(e) => put(k, e.target.value)} {...x} /><Err>{bad[k]}</Err></div>;
  return (
    <>
      <div className="log">
        <form id="pf" className="nf" noValidate ref={form} onSubmit={save}>
          <section className="start card"><Big p={p} name={f.name || '?'} photo={f.photo || null} /><div className="ct"><h2 className={cx(!f.name.trim() && 'empty')}>{f.name.trim() || 'Your name'}</h2><p>{f.job.trim() || 'Your job title'}<span className="now"><span className={cx('sq', dot(p))} />{statusText(p)}</span></p></div><Steps /></section>
          <div className="cols"><div>
            <fieldset className="ws-app-set">
              <legend>Appearance</legend>
              <p className="hint">Choose how Vernacular Workspace looks on this device, or match your system automatically.</p>
              <div className="ws-theme-grid" role="radiogroup" aria-label="Workspace theme">
                {[
                  { id: 'light', label: 'Light', desc: 'Warm paper & crisp white' },
                  { id: 'dark', label: 'Dark', desc: 'Studio obsidian dark' },
                  { id: 'system', label: 'System', desc: `Matches device (${sysTheme === 'dark' ? 'Dark' : 'Light'})` },
                ].map((opt) => {
                  const on = themePref === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={cx('ws-theme-card', `is-${opt.id}`, on && 'on')}
                      onClick={() => setTheme(opt.id)}
                    >
                      <span className="ws-theme-prev" aria-hidden="true">
                        <span className="wtp-rail" />
                        <span className="wtp-body">
                          <span className="wtp-bar" />
                          <span className="wtp-line w1" />
                          <span className="wtp-line w2" />
                        </span>
                      </span>
                      <span className="ws-theme-meta">
                        <strong>{opt.label}</strong>
                        <small>{opt.desc}</small>
                      </span>
                      {on && <span className="ws-theme-ck" aria-hidden="true"><Icon n="check" /></span>}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="ws-snd-set">
              <legend>Notifications &amp; sound</legend>
              <p className="hint">Vernacular Step — our studio marimba chime for messages, @mentions, and reminders. Incoming Hollers play a continuous ringtone until answered or dismissed, even in a background tab.</p>
              <div className="ws-snd-row">
                <button
                  type="button"
                  className={cx('btn', snd.on && 'orange')}
                  aria-pressed={snd.on}
                  onClick={() => patchSnd({ on: !snd.on }, !snd.on ? 'message' : null)}
                >
                  <Icon n="bell" />
                  <span>{snd.on ? 'Sound on' : 'Muted'}</span>
                </button>
                <div className="ws-snd-lvl" role="radiogroup" aria-label="Sound volume">
                  {[['subtle', 'Subtle'], ['standard', 'Standard'], ['loud', 'Loud']].map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={snd.level === id}
                      className={cx(snd.level === id && 'on')}
                      onClick={() => patchSnd({ level: id, on: true }, 'message')}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ws-snd-tests">
                <button type="button" className="btn" onClick={() => chime('message', { force: true })}><Icon n="play-fill" /><span>Test message</span></button>
                <button type="button" className="btn" onClick={() => chime('tag', { force: true })}><Icon n="play-fill" /><span>Test @mention</span></button>
                <button type="button" className="btn" onClick={() => chime('holler', { force: true })}><Icon n="play-fill" /><span>Test Holler</span></button>
              </div>
              <div className="ws-snd-desk">
                <div className="ws-snd-desk-copy">
                  <strong>Desktop notification bar</strong>
                  <small>
                    {alSt === 'on'
                      ? 'Laptop / browser alerts are on — pops up when you’re in another tab or app.'
                      : alSt === 'blocked'
                        ? 'Blocked in your browser — click the lock/tune icon in the address bar to allow notifications.'
                        : alSt === 'install'
                          ? 'Add to Home Screen on iPhone to receive alerts.'
                          : 'Turn on browser alerts so new messages pop up in your laptop’s notification bar.'}
                  </small>
                </div>
                <div className="ws-snd-desk-acts">
                  {['on', 'off', 'ask'].includes(alSt) && (
                    <button type="button" className={cx('btn', alSt !== 'on' && 'orange')} onClick={toggleDesk}>
                      <Icon n="bell" />
                      <span>{alSt === 'on' ? 'Turn off alerts' : 'Turn on alerts'}</span>
                    </button>
                  )}
                  {!['none', 'install', 'blocked'].includes(alSt) && (
                    <button type="button" className="btn" onClick={testDesk}>
                      <Icon n="play-fill" />
                      <span>Test popup</span>
                    </button>
                  )}
                </div>
              </div>
            </fieldset>
            <fieldset><legend>Photo</legend><div className="ph"><label className="btn up"><input type="file" accept="image/*" onChange={(e) => { choose(e.target.files[0]); e.target.value = ''; }} />{f.photo ? 'Change photo' : 'Choose a photo'}</label>{f.photo && <button type="button" className="btn" onClick={() => setEditSrc(rawUrl.current || f.photo)}>Adjust</button>}{f.photo && <button type="button" className="btn" onClick={() => put('photo', '')}>Remove</button>}<span>Crop, zoom and rotate before saving.</span></div><Err>{pic}</Err></fieldset>
            <div className="two even">{field('name', 'Name', 50)}{field('job', 'Job title', 50, { placeholder: 'Designer' })}{field('phone', 'Phone or WhatsApp', 20, { inputMode: 'tel' })}{field('about', 'Come to me for', 60)}</div>
          </div>
          {groups.length > 0 && <fieldset><legend>Your role in each group</legend><p className="hint">Shown next to your name in that group.</p><div className="rows">{groups.map((g) => <label className="rl" key={g.id}><span className="trunc">{g.name}</span><input className="inp" list="roleList" maxLength={40} value={f.roles[g.id] ?? ''} onChange={(e) => put('roles', { ...f.roles, [g.id]: e.target.value })} /></label>)}</div><datalist id="roleList">{ROLES.map((r) => <option key={r} value={r} />)}</datalist></fieldset>}
          </div></form>
      </div>
      <div className="foot"><p aria-live="polite">{first ? 'Add your job title so the team knows who you are.' : changed ? 'You have changes that are not saved.' : 'Everything is saved.'}</p><button type="button" className="btn" onClick={nav.home}>{first ? 'Later' : 'Cancel'}</button><button className="btn dark" form="pf" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
      {editSrc && <PhotoEditor src={editSrc} onClose={() => setEditSrc(null)} onApply={(dataUrl) => { put('photo', dataUrl); setEditSrc(null); }} />}
    </>
  );
}

export function PersonPanel({ e, g }) {
  const s = useStore(), nav = useContext(Nav), p = s.person(e), nm = p.name.split(' ')[0];
  const why = s.reach.filter((r) => r.to === e && r.state === 'said' && r.why && p.back).at(-1);
  const tel = p.phone.replace(/[^\d+]/g, '');
  return (
    <>
      <div className="phead"><h2>Profile</h2><button type="button" className="x" aria-label="Close profile" onClick={() => nav.setPanel(null, true)}><Icon n="x" /></button></div>
      <div className="pbody pr">
        <Big p={p} className="wide" /><h2>{p.name}</h2><p className="job">{g && g.kind !== 'dm' && g.who.some((x) => x.e === e) ? s.role(g, e) : p.job}</p>
        <p className="now"><span className={cx('sq', dot(p))} />{statusText(p)}</p>
        {why && <p className="why"><strong>{why.why}</strong><small>Only {why.from === s.me ? 'you' : s.first(why.from)} and line managers can see this.</small></p>}
        {p.active && e !== s.me && <div className="act"><button type="button" className="btn dark" onClick={async () => { const id = await s.dm(e); if (id) nav.go({ g: id }); }}>Message</button><button type="button" className="btn" onClick={async () => { const id = await s.dm(e); if (id) { nav.go({ g: id }); s.call.join(s.groups[id]); } }}><Icon n="headphones" />Holler</button></div>}
        <dl>{p.about && <><dt>Come to {nm} for</dt><dd>{p.about}</dd></>}{p.phone && <><dt>Phone or WhatsApp</dt><dd className="num"><a href={`tel:${tel}`}>{p.phone}</a></dd></>}<dt>Email</dt><dd className="brk-all"><a href={`mailto:${p.e}`}>{p.e}</a></dd></dl>
        <h3>Groups you share</h3>{s.shared(e).map((x) => <button type="button" className="gr" key={x.id} onClick={() => nav.go({ g: x.id })}><span className="trunc">{x.name}</span><small className="trunc">{s.role(x, e)}</small></button>)}
      </div>
    </>
  );
}
