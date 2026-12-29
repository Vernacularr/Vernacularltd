// Workspace Appearance Theme Engine: Light (Warm Paper), Dark (Studio Obsidian), or System.
// Persisted in localStorage ('vws-theme') and mirrored onto <html data-ws-theme="light|dark">
// so portals (Base UI popovers, dialogs, tooltips) match the active workspace theme seamlessly.
import { useEffect, useState } from 'react';

export const THEME_KEY = 'vws-theme';
const VALID = new Set(['system', 'light', 'dark']);
const listeners = new Set();

export function getThemePref() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return VALID.has(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function getSystemTheme() {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function resolveTheme(pref = getThemePref(), sys = getSystemTheme()) {
  if (pref === 'light' || pref === 'dark') return pref;
  return sys;
}

export function applyWsTheme(resolved) {
  try {
    document.documentElement.setAttribute('data-ws-theme', resolved);
  } catch { /* ssr / private */ }
}

export function clearWsTheme() {
  try {
    document.documentElement.removeAttribute('data-ws-theme');
  } catch { /* ignore */ }
}

export function setThemePref(next) {
  const pref = VALID.has(next) ? next : 'system';
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch { /* private */ }
  const resolved = resolveTheme(pref);
  applyWsTheme(resolved);
  listeners.forEach((fn) => fn(pref));
  return pref;
}

export function useWsTheme() {
  const [pref, setPrefState] = useState(getThemePref);
  const [system, setSystem] = useState(getSystemTheme);

  useEffect(() => {
    const onChange = (p) => setPrefState(p);
    listeners.add(onChange);

    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMq = (e) => setSystem(e.matches ? 'dark' : 'light');
    if (mq?.addEventListener) mq.addEventListener('change', onMq);
    else if (mq?.addListener) mq.addListener(onMq);

    const onStorage = (e) => {
      if (e.key === THEME_KEY) setPrefState(getThemePref());
    };
    window.addEventListener('storage', onStorage);

    return () => {
      listeners.delete(onChange);
      if (mq?.removeEventListener) mq.removeEventListener('change', onMq);
      else if (mq?.removeListener) mq.removeListener(onMq);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const resolved = resolveTheme(pref, system);
  return { pref, resolved, system, setPref: setThemePref };
}
