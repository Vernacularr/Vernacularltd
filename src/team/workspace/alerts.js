// Alerts on this phone or computer, even when the workspace is closed.
const KEY = 'vws-alerts';
const bytes = (k) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const iPhone = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode:standalone)').matches || navigator.standalone === true;
const get = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const put = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private window */ } };

// on | off | ask | blocked | install (an iPhone needs it on the Home Screen first) | none
export function alertState() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return iPhone() && !installed() ? 'install' : 'none';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission === 'granted' && get() === 'on') return 'on';
  return get() ? 'off' : 'ask';
}
export const later = () => put('later');

export async function ready() { if ('serviceWorker' in navigator) return navigator.serviceWorker.register('/team-sw.js', { scope: '/team' }); return null; }
async function subscribe(store) {
  await ready();
  const reg = await navigator.serviceWorker.getRegistration('/team');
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
  if (!store.pushKey) { store.say('Alerts are still being set up. Try again in a few minutes.'); return false; }
  if (await Notification.requestPermission() !== 'granted') { later(); store.say('Alerts are blocked for this site. Allow them in your browser settings.'); return false; }
  try { await subscribe(store); put('on'); store.say('Alerts are on for this device'); return true; } catch { store.say('Alerts didn’t turn on. Check your connection and try again.'); return false; }
}
export async function turnOff(store) {
  put('off');
  const sub = await (await navigator.serviceWorker.getRegistration('/team'))?.pushManager.getSubscription();
  if (sub) { await store.rpc('ws_push_drop', { p_endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  store.say('Alerts are off for this device');
}
// the person signed in here may have changed, or the browser may have made a new address
export function refresh(store) { if (alertState() === 'on' && store.pushKey) subscribe(store).catch(() => {}); }

// two short notes for a message. Browsers only allow sound after the person has clicked somewhere in the page
let ctx;
export function chime() {
  try {
    ctx ||= new AudioContext(); ctx.resume().catch(() => {});
    [[784, 0], [1047, 0.11]].forEach(([f, d]) => {
      const t = ctx.currentTime + d, o = ctx.createOscillator(), v = ctx.createGain();
      o.frequency.value = f; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(0.1, t + 0.015); v.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(v).connect(ctx.destination); o.start(t); o.stop(t + 0.4);
    });
  } catch { /* no sound on this device */ }
}
