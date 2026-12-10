import { useEffect, useState } from 'react';
import LinkPage from '../links/LinkPage.jsx';
import { supabaseUrl, supabaseAnonKey } from '../config.js';

// views and clicks for the Stats tab in /team; sent in the background so a tap never waits on it
function track(kind, id) {
  const body = JSON.stringify({ kind, id, src: new URLSearchParams(window.location.search).get('src') || '', ref: document.referrer || '' });
  try {
    if (navigator.sendBeacon?.('/api/links-event', body)) return;
    fetch('/api/links-event', { method: 'POST', body, keepalive: true }).catch(() => {});
  } catch { /* stats are never worth breaking the page for */ }
}

// vernacularltd.com/links: the page in the social bios. It reads the copy published in /team
// each time it opens, so a publish shows here straight away.
export default function Links() {
  const [doc, setDoc] = useState(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    document.title = 'Vernacular links';
    fetch(`${supabaseUrl}/rest/v1/rpc/link_page_live`, {
      method: 'POST', cache: 'no-store',
      headers: { apikey: supabaseAnonKey, 'Content-Type': 'application/json' }, body: '{}',
    }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (d) { setDoc(d); track('view'); } else setErr(true); })
      .catch(() => setErr(true));
  }, []);

  if (err) {
    // the database can't be reached: still send people somewhere useful
    return <LinkPage doc={{ items: [{ id: 'f', type: 'link', title: 'Visit our website', url: '/' }] }} />;
  }
  if (!doc) return <div className="lk" aria-busy="true" />;
  return <LinkPage doc={doc} onTap={(id) => track('click', id)} />;
}
