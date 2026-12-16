import { useEffect, useRef, useState } from 'react';
import { COLOUR_HEX, HAS_OPTIONS } from './kit.js';

// A campaign form page (like vernacularltd.com/13th-month), drawn from the content published in /team.
// In the editor it runs as a preview: nothing is sent and nothing animates in.

const ERR_FIELDS = 'Please fill in the highlighted fields.';
const ERR_SEND = "Sorry, that didn't send. Please try again, or email us at contact@vernacularltd.com.";
const isEmail = (s) => /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(s);
const isLink = (s) => /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(s);

function missing(q, v, other) {
  if (q.type === 'many') {
    const picked = v || [];
    if (q.required && !picked.length) return true;
    return picked.includes('Other') && !String(other || '').trim();
  }
  if (q.type === 'agree') return q.required && !v;
  const s = String(v || '').trim();
  if (!s) return !!q.required;
  if (q.type === 'email') return !isEmail(s);
  if (q.type === 'link') return !isLink(s);
  return false;
}

export default function FormView({ doc, slug, preview = false }) {
  const [answers, setAnswers] = useState({});
  const [bad, setBad] = useState(new Set());
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const loadedAt = useRef(Date.now());
  const trap = useRef(null);
  const dialog = useRef(null);

  const colour = COLOUR_HEX[doc.colour] || COLOUR_HEX.purple;
  const questions = (doc.questions || []).filter((q) => String(q.label || '').trim());
  const rv = preview ? '' : ' rv';
  const id = (q) => `fq-${q.id}`;
  const set = (q, v) => {
    setAnswers((a) => ({ ...a, [q.id]: v }));
    if (bad.has(q.id)) setBad((b) => { const n = new Set(b); n.delete(q.id); return n; });
  };
  const toggle = (q, opt) => {
    const now = answers[q.id] || [];
    set(q, now.includes(opt) ? now.filter((x) => x !== opt) : [...now, opt]);
  };

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (done && !d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }
    if (!done && d.open) d.close();
  }, [done]);

  const submit = async (e) => {
    e.preventDefault();
    if (preview || sending) return;
    const wrong = questions.filter((q) => missing(q, answers[q.id], answers[`${q.id}:other`])).map((q) => q.id);
    setBad(new Set(wrong));
    if (wrong.length) {
      setErr(ERR_FIELDS);
      document.getElementById(`fq-${wrong[0]}`)?.focus();
      return;
    }
    setErr('');
    setSending(true);
    // each answer goes out with its question, so the email and /team read like the form
    const fields = [
      ...(doc.campaign ? [{ label: 'Campaign', value: doc.campaign }] : []),
      ...questions.map((q) => {
        let v = answers[q.id];
        if (q.type === 'many') {
          v = (v || []).map((x) => (x === 'Other' && answers[`${q.id}:other`] ? `Other: ${answers[`${q.id}:other`].trim()}` : x)).join(', ');
        } else if (q.type === 'agree') v = v ? 'Yes' : '';
        return { label: q.label.trim(), value: String(v || '').trim(), ...(q.key ? { key: q.key } : {}) };
      }),
    ];
    let ok = false;
    try {
      const r = await fetch('/api/enquiry', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: doc.kind || 'creator', page: `/${slug}`, fields, website: trap.current?.value || '', elapsed: Date.now() - loadedAt.current }),
      });
      ok = r.ok && (await r.json().catch(() => ({}))).ok === true;
    } catch { ok = false; }
    setSending(false);
    if (!ok) { setErr(ERR_SEND); return; }
    setAnswers({});
    setDone(true);
  };

  const side = doc.side || {};
  const closed = doc.open === false;

  return (
    <main id="main" className="fm-page" style={{ '--c': colour }}>
      <section className="pg-hero dark aud" style={{ '--c': colour }} aria-labelledby="fm-h">
        <div className="inner aud-grid">
          <div>
            {/* the site's script splits a title into rising words; the preview keeps it whole so it updates as you type */}
            <h1 className={`pg-h1${rv}`} id="fm-h">{preview ? <span>{doc.title || 'Untitled form'}</span> : (doc.title || 'Untitled form')}</h1>
            {doc.intro && <p className={`pg-lead${rv}`}>{doc.intro}</p>}
            {!closed && doc.cta && <a className={`btn btn-cream${rv}`} href="#form" tabIndex={preview ? -1 : undefined}>{doc.cta}</a>}
          </div>
          <div className={`aud-vis fm-vis lt${rv}`} aria-hidden="true">
            <div className="lfield in-vis" data-field="" style={{ '--c': '#F2EEE4' }} />
            {doc.mark ? <span className="fm-num">{doc.mark}</span> : <span className="big" />}
          </div>
        </div>
      </section>
      <div className="seam" data-to="cream" style={{ background: 'var(--black) var(--tex-dark)' }} aria-hidden="true" />
      <section className="cream ct-forms aud-form" id="form" aria-label={`${doc.title || 'Form'} form`}>
        <div className="inner">
          <div className="ct-panel on" data-solo="" style={{ '--c': colour }}>
            <div className="ct-side">
              {side.heading && <h2 className="ct-h">{side.heading}</h2>}
              {side.body && <p className="ct-body">{side.body}</p>}
              {(side.nudgeTitle || side.nudgeBody) && (
                <div className="ct-nudge">
                  <span className="nd-tk" aria-hidden="true"><i /><i /><i /><i /></span>
                  {side.nudgeTitle && <strong>{side.nudgeTitle}</strong>}
                  {side.nudgeBody && <p>{side.nudgeBody}</p>}
                </div>
              )}
            </div>
            {closed ? (
              <div className="fm-closed" role="status"><p>{doc.closedNote || 'This form is closed.'}</p></div>
            ) : (
              <form className="ct-form" noValidate onSubmit={submit}>
                {questions.map((q) => <Question key={q.id} q={q} id={id(q)} value={answers[q.id]} other={answers[`${q.id}:other`]}
                  bad={bad.has(q.id)} preview={preview}
                  onChange={(v) => set(q, v)} onToggle={(o) => toggle(q, o)}
                  onOther={(v) => { setAnswers((a) => ({ ...a, [`${q.id}:other`]: v })); }} />)}
                <input ref={trap} type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true"
                  style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0 }} />
                <button className="btn btn-black ct-submit" type="submit" disabled={sending} tabIndex={preview ? -1 : undefined}>{sending ? 'Sending…' : 'Submit'}</button>
                {err && <p className="ct-err" role="alert">{err}</p>}
                <p className="ct-privacy">{doc.privacy ? `${doc.privacy.trim()} ` : ''}See our <a href="/privacy">privacy policy</a>.</p>
              </form>
            )}
          </div>
        </div>
      </section>
      {!preview && (
        <dialog className="ct-done" ref={dialog} aria-labelledby="fm-done-h" onClose={() => setDone(false)}
          onClick={(e) => { if (e.target === e.currentTarget) setDone(false); }}>
          <div className="done-art" aria-hidden="true">
            <span className="ring" /><i /><i /><i /><i />
            <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#1B1B1A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <h2 id="fm-done-h">{doc.done?.title || "Thanks. We've Got Your Answers."}</h2>
          {doc.done?.body && <p>{doc.done.body}</p>}
          <button className="btn btn-black" type="button" onClick={() => setDone(false)}>Close</button>
        </dialog>
      )}
      <div className="seam" data-to="orange" style={{ background: 'var(--cream) var(--tex-cream)' }} aria-hidden="true" />
    </main>
  );
}

function Question({ q, id, value, other, bad, preview, onChange, onToggle, onOther }) {
  const cls = `fld${bad ? ' bad' : ''}`;
  const opt = !q.required && q.type !== 'agree' ? <span className="opt"> (Optional)</span> : null;
  const options = (q.options || []).map((o) => String(o).trim()).filter(Boolean);
  const tab = preview ? -1 : undefined;

  if (HAS_OPTIONS.has(q.type) && q.type !== 'dropdown') {
    const many = q.type === 'many';
    const all = many && q.other ? [...options, 'Other'] : options;
    return (
      <fieldset className={cls}>
        <legend>{q.label}{opt}</legend>
        <div className="fm-chips">
          {all.map((o, i) => (
            <label className="fm-chip" key={o}>
              <input id={i === 0 ? id : undefined} type={many ? 'checkbox' : 'radio'} name={id} value={o} tabIndex={tab}
                checked={many ? (value || []).includes(o) : value === o}
                onChange={() => (many ? onToggle(o) : onChange(o))} />
              <span>{o}</span>
            </label>
          ))}
        </div>
        {many && q.other && (value || []).includes('Other') && (
          <input className="fm-other" type="text" aria-label={`${q.label}: other`} placeholder="Which others?" maxLength={160}
            value={other || ''} onChange={(e) => onOther(e.target.value)} />
        )}
      </fieldset>
    );
  }
  if (q.type === 'agree') {
    return (
      <div className={cls}>
        <label className="fm-agree">
          <input id={id} type="checkbox" checked={!!value} tabIndex={tab} onChange={(e) => onChange(e.target.checked)} />
          <span>{q.label}</span>
        </label>
      </div>
    );
  }
  const common = { id, value: value || '', tabIndex: tab, placeholder: q.placeholder || '', 'aria-invalid': bad || undefined, onChange: (e) => onChange(e.target.value) };
  return (
    <div className={cls}>
      <label htmlFor={id}>{q.label}{opt}</label>
      {q.type === 'long' ? <textarea rows={4} maxLength={3000} {...common} />
        : q.type === 'dropdown' ? (
          <div className="sel">
            <select {...common} required>
              <option value="" disabled>Select an option</option>
              {options.map((o) => <option key={o}>{o}</option>)}
            </select>
          </div>
        ) : (
          <input maxLength={300} {...common}
            type={{ email: 'email', phone: 'tel', link: 'url' }[q.type] || 'text'}
            autoComplete={{ email: 'email', phone: 'tel' }[q.type] || (q.key === 'name' ? 'name' : undefined)}
            inputMode={q.type === 'link' ? 'url' : undefined} />
        )}
    </div>
  );
}
