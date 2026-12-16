import { useEffect, useState } from 'react';
import Page from '../components/Page.jsx';
import initSite from '../effects/site.js';
import FormView from '../forms/FormView.jsx';
import { slugOk } from '../forms/kit.js';
import { supabaseUrl, supabaseAnonKey } from '../config.js';

// A campaign form at vernacularltd.com/<its address>, e.g. /13th-month. It reads the copy published
// in /team (Content, Links, Forms) each time it opens, so a publish shows here straight away.

// the form address in a path like "/13th-month", or null when the path can't be a form
export function formSlug(pathname) {
  const m = /^\/([a-z0-9-]+)\/?$/.exec(pathname || '');
  return m && slugOk(m[1]) ? m[1] : null;
}

const plain = (t) => String(t || '').trim().replace(/[.!]+$/, '');

function FormShell({ doc, slug, preview }) {
  return (
    <Page path={`/${slug}`} title={`${plain(doc.title) || 'Form'} · Vernacular`} description={doc.intro || ''} bodyClass="pg" init={initSite}>
      <FormView doc={doc} slug={slug} preview={preview} />
    </Page>
  );
}

// fallback: what to show when there is no form at this address (the home page, or the holding page)
export default function FormPage({ slug, fallback }) {
  const [state, setState] = useState({ slug: null, doc: null, status: 'loading' });

  useEffect(() => {
    let gone = false;
    fetch(`${supabaseUrl}/rest/v1/rpc/form_live`, {
      method: 'POST', cache: 'no-store',
      headers: { apikey: supabaseAnonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_slug: slug }),
    // 404: the lookup itself isn't set up, so there's no form here either
    }).then((r) => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (!gone) setState({ slug, doc: d || null, status: d ? 'ok' : 'missing' }); })
      .catch(() => { if (!gone) setState({ slug, doc: null, status: 'error' }); });
    return () => { gone = true; };
  }, [slug]);

  if (state.slug !== slug || state.status === 'loading') return <div className="fm-loading" aria-busy="true" style={{ minHeight: '100vh', background: '#1B1B1A' }} />;
  if (state.status === 'missing') return fallback;
  if (state.status === 'error') {
    const doc = { title: 'This Page Didn’t Load.', intro: 'Please refresh the page in a moment, or email us at contact@vernacularltd.com.', open: false, closedNote: 'Please refresh the page in a moment.', questions: [] };
    return <FormShell doc={doc} slug={slug} preview />;
  }
  return <FormShell doc={state.doc} slug={slug} />;
}

// /forms/preview: the editor in /team shows this in a frame and sends it the form as you type
export function FormPreview() {
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'form-preview') return;
      setMsg({ doc: e.data.doc || {}, slug: e.data.slug || 'form' });
    };
    // links in the preview go nowhere: it's only a picture of the page
    const stop = (e) => { if (e.target.closest?.('a')) { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener('message', onMessage);
    document.addEventListener('click', stop, true);
    window.parent?.postMessage({ type: 'form-preview-ready' }, window.location.origin);
    return () => { window.removeEventListener('message', onMessage); document.removeEventListener('click', stop, true); };
  }, []);
  if (!msg) return <div style={{ minHeight: '100vh', background: '#1B1B1A' }} />;
  return <FormShell doc={msg.doc} slug={msg.slug} preview />;
}
