// Team access, Form responses: the emails that can open the private page vernacularltd.com/responses.
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ago, fmtDate } from './shared.js';
import './responses.css';

const LINK = 'https://www.vernacularltd.com/responses';

export default function ResponseViewers({ api, onClose }) {
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const closeRef = useRef(null);
  const load = () => api.responseViewers.list().then(setData);
  useEffect(() => {
    load().catch((e) => setErr(e.message));
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const campaign = picked || data?.campaigns[0] || '';
  const viewers = (data?.viewers || []).filter((v) => v.campaign === campaign);
  const run = async (f, done) => {
    setBusy(true); setErr('');
    let ok = true;
    try { await f(); await load(); toast.success(done); } catch (e) { setErr(e.message); ok = false; }
    setBusy(false);
    return ok;
  };
  const add = async (e) => {
    e.preventDefault();
    const v = email.trim().toLowerCase();
    if (!/^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(v)) { setErr('Check the email address.'); return; }
    if (await run(() => api.responseViewers.add(v, campaign), `${v} can now open the page`)) setEmail('');
  };
  const copy = () => navigator.clipboard.writeText(LINK).then(() => toast.success('Link copied'), () => setErr(`Copy it from here: ${LINK}`));
  return (
    <>
      <div className="tm-panel-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="tm-panel fx-panel" aria-label="Who can view form responses">
        <header className="fx-panel-hero">
          <div className="fx-panel-top"><span className="fx-panel-eyebrow">Form responses</span>
            <button ref={closeRef} type="button" className="fx-panel-x" onClick={onClose} aria-label="Close">×</button></div>
          <h2>Who can view</h2>
          <p className="fx-panel-meta">They can read every response, decide and leave notes. They don't join the team.</p>
        </header>
        {err && <p className="tm-error" role="alert">{err}</p>}
        {data && !campaign && <p className="tm-meta">No form has any responses yet.</p>}
        {campaign && (
          <>
            {data.campaigns.length > 1 && (
              <label className="fx-field"><span>Form</span>
                <select value={campaign} onChange={(e) => setPicked(e.target.value)}>{data.campaigns.map((c) => <option key={c}>{c}</option>)}</select></label>
            )}
            <form className="rs-add" onSubmit={add} noValidate>
              <label className="fx-field"><span>Add an email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></label>
              <button type="submit" className="tm-btn tm-btn-dark" disabled={busy || !email.trim()}>Add</button>
            </form>
            <section>
              <h3>{campaign}</h3>
              {!viewers.length ? <p className="tm-meta">Nobody can open these responses yet. Add your own email too if you want to.</p> : (
                <ul className="rs-people">
                  {viewers.map((v) => (
                    <li key={v.email}>
                      <div><b>{v.email}</b><small title={fmtDate(v.last_seen_at || v.added_at)}>{v.last_seen_at ? `Last opened ${ago(v.last_seen_at)}` : 'Not opened yet'}</small></div>
                      <button type="button" className="tm-btn" disabled={busy} onClick={() => run(() => api.responseViewers.remove(v.email, campaign), `${v.email} can't open the page any more`)}>Remove</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
        {!data && !err && <p className="tm-meta">Loading…</p>}
        <section className="rs-share">
          <h3>The link to send them</h3>
          <p className="tm-meta">{LINK.replace('https://www.', '')}. They type the email you added and they're in. Anyone who knows that email can get in too, so only share the link with people you trust.</p>
          <button type="button" className="tm-btn" onClick={copy}>Copy link</button>
        </section>
      </aside>
    </>
  );
}
