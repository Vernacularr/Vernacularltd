// Alerts on this phone or computer, even when the workspace is closed.
const KEY = 'vws-alerts';
const bytes = (k) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const iPhone = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode:standalone)').matches || navigator.standalone === true;
const get = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const put = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private window */ } };

// on | off | ask | blocked | install (an iPhone needs it on the Home Screen first) | none
export function alertState() {
  if (!('Notification' in window)) return iPhone() && !installed() ? 'install' : 'none';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission === 'granted' && get() !== 'off') return 'on';
  return get() ? 'off' : 'ask';
}
export const later = () => put('later');

export async function ready() { if ('serviceWorker' in navigator) return navigator.serviceWorker.register('/team-sw.js', { scope: '/team' }); return null; }
async function subscribe(store) {
  await ready();
  const reg = await navigator.serviceWorker.getRegistration('/team');
  if (!reg) return;
  if (reg.installing) await new Promise((r) => { const w = reg.installing; w.onstatechange = () => w.state === 'activated' && r(); setTimeout(r, 4000); });
  const key = bytes(store.pushKey);
  let sub = await reg.pushManager.getSubscription();
  const old = sub && new Uint8Array(sub.options.applicationServerKey || []);
  if (sub && (old.length !== key.length || old.some((b, i) => b !== key[i]))) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  await store.rpc('ws_push_save', { p: { endpoint, keys } });
}
export async function turnOn(store) {
  if (!('Notification' in window)) { store.say('This browser does not support desktop notifications.'); return false; }
  if (await Notification.requestPermission() !== 'granted') {
    later();
    store.say('Notifications are blocked for this site. Allow them in your browser address bar.');
    return false;
  }
  put('on');
  if (store?.pushKey && 'serviceWorker' in navigator && 'PushManager' in window) {
    try { await subscribe(store); } catch { /* Closed-tab Web Push optional; desktop banners still work */ }
  }
  store.say('Desktop notifications are on for this device');
  return true;
}
export async function turnOff(store) {
  put('off');
  const sub = 'serviceWorker' in navigator ? await (await navigator.serviceWorker.getRegistration('/team'))?.pushManager?.getSubscription() : null;
  if (sub) { await store.rpc('ws_push_drop', { p_endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  store.say('Alerts are off for this device');
}
// the person signed in here may have changed, or the browser may have made a new address
export function refresh(store) { if (alertState() === 'on' && store.pushKey) subscribe(store).catch(() => {}); }

// Instant OS notification bar alert (laptop/phone) when the workspace tab is unfocused or in background
export function showDesktopNotification({ title, body, tag, urgent = false, force = false, onClick } = {}) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return null;
    if (!force && (get() === 'off' || (document.hasFocus() && document.visibilityState === 'visible'))) return null;
    const opts = {
      body: body || '',
      tag: tag || undefined,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      silent: true, // Vernacular Step plays its own unique sound cleanly without OS double-beep
      requireInteraction: !!urgent,
    };
    const n = new Notification(title || 'Vernacular Workspace', opts);
    n.onclick = () => {
      try { window.focus(); } catch { /* ignore */ }
      try { onClick?.(); } catch { /* ignore */ }
      try { n.close(); } catch { /* ignore */ }
    };
    return n;
  } catch {
    // Some mobile browsers (e.g. Android Chrome) require serviceWorker.showNotification
    try {
      navigator.serviceWorker?.getRegistration('/team').then((reg) => {
        reg?.showNotification(title || 'Vernacular Workspace', {
          body: body || '',
          tag: tag || undefined,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          silent: true,
          requireInteraction: !!urgent,
        }).catch(() => {});
      }).catch(() => {});
    } catch { /* ignore */ }
    return null;
  }
}

// ── Vernacular Step: unique signature notification sound engine ──
const SOUND_KEY = 'vws-sound';
const VOL = { subtle: 0.55, standard: 1.0, loud: 1.45 };
let ctx;
let knockBuf;
let ringTimer = null;
let ringNotif = null;
let ringUnlockFn = null;
let ringActive = false;

export function soundPref() {
  try {
    const raw = JSON.parse(localStorage.getItem(SOUND_KEY) || '{}');
    return {
      on: raw.on !== false,
      level: VOL[raw.level] ? raw.level : 'standard',
    };
  } catch {
    return { on: true, level: 'standard' };
  }
}

export function setSoundPref(patch) {
  const next = { ...soundPref(), ...patch };
  try { localStorage.setItem(SOUND_KEY, JSON.stringify(next)); } catch { /* private window */ }
  return next;
}

function getAudioCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx || ctx.state === 'closed') ctx = new AC();
  return ctx;
}

// Call inside real user gestures so Chrome/Edge/Safari keep AudioContext unlocked for incoming messages
export function unlockSound() {
  try {
    const c = getAudioCtx();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
  } catch { /* no audio */ }
}

function getKnockBuffer(c) {
  if (knockBuf && knockBuf.sampleRate === c.sampleRate) return knockBuf;
  const len = Math.floor(c.sampleRate * 0.014);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
  }
  knockBuf = buf;
  return buf;
}

function playStepNote(c, freq, delay, dur, peak, { shimmer = false, knock = false } = {}) {
  const t = c.currentTime + delay;
  // Warm marimba body (triangle fundamental + soft sine octave harmonic)
  const osc = c.createOscillator();
  const bodyGain = c.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, t);
  bodyGain.gain.setValueAtTime(0.0001, t);
  bodyGain.gain.linearRampToValueAtTime(peak, t + 0.008);
  bodyGain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  osc.connect(bodyGain).connect(c.destination);
  osc.start(t);
  osc.stop(t + dur + 0.04);

  const sub = c.createOscillator();
  const subGain = c.createGain();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(freq * (shimmer ? 1.5 : 2), t);
  subGain.gain.setValueAtTime(0.0001, t);
  subGain.gain.linearRampToValueAtTime(peak * (shimmer ? 0.22 : 0.14), t + 0.006);
  subGain.gain.exponentialRampToValueAtTime(0.0005, t + dur * 0.65);
  sub.connect(subGain).connect(c.destination);
  sub.start(t);
  sub.stop(t + dur * 0.7);

  if (knock) {
    const ns = c.createBufferSource();
    ns.buffer = getKnockBuffer(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(Math.min(2600, freq * 2.1), t);
    bp.Q.setValueAtTime(4.5, t);
    const ng = c.createGain();
    ng.gain.setValueAtTime(peak * 0.35, t);
    ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.014);
    ns.connect(bp).connect(ng).connect(c.destination);
    ns.start(t);
  }
}

// kind: 'message' | 'tag' | 'soft' | 'holler'
export async function chime(kind = 'message', opts = {}) {
  try {
    const pref = soundPref();
    if (!opts.force && !pref.on) return;
    const c = getAudioCtx();
    if (!c) return;
    if (c.state === 'suspended') {
      try { await c.resume(); } catch { return; }
    }
    if (c.state !== 'running') return;
    const m = VOL[pref.level] || 1;
    if (kind === 'soft') {
      // Gentle single warm pop inside the open chat you're currently watching
      playStepNote(c, 880, 0, 0.17, 0.16 * m, { knock: true });
    } else if (kind === 'tag') {
      // Unmistakable ascending 4-step Vernacular studio chord (D5 -> F#5 -> A5 -> D6)
      playStepNote(c, 587.33, 0, 0.24, 0.24 * m, { knock: true });
      playStepNote(c, 739.99, 0.065, 0.26, 0.24 * m);
      playStepNote(c, 880.0, 0.13, 0.3, 0.26 * m);
      playStepNote(c, 1174.66, 0.195, 0.42, 0.28 * m, { shimmer: true });
    } else if (kind === 'holler') {
      // Rhythmic 2-phrase Vernacular Holler ringtone (D5 -> A5 -> D6 · F#5 -> A5 -> D6)
      playStepNote(c, 587.33, 0, 0.24, 0.30 * m, { knock: true });
      playStepNote(c, 880.0, 0.13, 0.26, 0.32 * m, { shimmer: true });
      playStepNote(c, 1174.66, 0.26, 0.42, 0.34 * m, { shimmer: true });
      playStepNote(c, 739.99, 0.62, 0.24, 0.28 * m, { knock: true });
      playStepNote(c, 880.0, 0.75, 0.26, 0.30 * m, { shimmer: true });
      playStepNote(c, 1174.66, 0.88, 0.52, 0.34 * m, { shimmer: true });
    } else {
      // 'message': crisp 2-step warm marimba (D5 -> A5 + subtle E6 shimmer)
      playStepNote(c, 587.33, 0, 0.26, 0.24 * m, { knock: true });
      playStepNote(c, 880.0, 0.095, 0.36, 0.26 * m, { shimmer: true, knock: true });
    }
  } catch { /* no sound on this device */ }
}

function clearRingUnlock() {
  if (!ringUnlockFn) return;
  window.removeEventListener('pointerdown', ringUnlockFn);
  window.removeEventListener('keydown', ringUnlockFn);
  ringUnlockFn = null;
}

// Continuous repeating ringtone loop for incoming Hollers (independent of React component mount)
export function startHollerRing({ force = false } = {}) {
  stopHollerRing();
  ringActive = true;
  chime('holler', { force });
  ringTimer = setInterval(() => {
    if (ringActive) chime('holler', { force });
  }, 2150);
  const c = getAudioCtx();
  if (c && c.state === 'suspended') {
    ringUnlockFn = () => {
      clearRingUnlock();
      unlockSound();
      if (ringActive) chime('holler', { force });
    };
    window.addEventListener('pointerdown', ringUnlockFn, { once: true, passive: true });
    window.addEventListener('keydown', ringUnlockFn, { once: true, passive: true });
  }
}

export function stopHollerRing() {
  ringActive = false;
  if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
  clearRingUnlock();
  if (ringNotif) {
    try { ringNotif.close(); } catch { /* ignore */ }
    ringNotif = null;
  }
}

// Show a persistent desktop notification when the tab is unfocused so the user sees who is hollering
export function showRingNotification({ caller, where, groupId }) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return null;
    if (get() === 'off' || (document.hasFocus() && document.visibilityState === 'visible')) return null;
    if (ringNotif) { try { ringNotif.close(); } catch { /* ignore */ } }
    ringNotif = new Notification(`${caller} is hollering`, {
      body: `${where} — Click to open Vernacular Workspace`,
      tag: `ring-${groupId}`,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      renotify: true,
      requireInteraction: true,
      silent: true, // Vernacular's own continuous ringtone plays cleanly without OS overlap
    });
    ringNotif.onclick = () => {
      try { window.focus(); } catch { /* ignore */ }
      try { ringNotif?.close(); } catch { /* ignore */ }
      ringNotif = null;
    };
    return ringNotif;
  } catch {
    return null;
  }
}
