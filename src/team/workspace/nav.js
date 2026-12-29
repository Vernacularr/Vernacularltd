// Moving around. The address always says where you are, so links in alerts and emails open the right place
// and the phone's Back button works.
import { createContext } from 'react';

export const Nav = createContext(null);
const KEYS = ['v', 'g', 'm', 'p', 'q', 't', 'tab', 'pg', 'scope', 'pr', 'gl', 'holler'];
export function readRoute() { const q = new URLSearchParams(window.location.search); return Object.fromEntries(KEYS.map((k) => [k, q.get(k)]).filter((x) => x[1])); }
export function routeUrl(r) {
  const now = new URLSearchParams(window.location.search), q = new URLSearchParams({ view: 'workspace' });
  if (import.meta.env.DEV && now.get('as')) q.set('as', now.get('as'));
  for (const k of KEYS) if (r[k]) q.set(k, r[k]);
  return `/team?${q}`;
}
