import { useEffect, useRef, useState } from 'react';
import { TYPES, KEYS, KINDS, COLOUR_NAMES, HAS_OPTIONS, HAS_PLACEHOLDER, blankForm, blankQuestion, slugify, slugOk, RESERVED, problems } from '../forms/kit.js';

// Content, Links, Forms: campaign sign-up pages like vernacularltd.com/13th-month. Edits save as
// they type; nothing reaches the live page until someone presses Publish changes.

const SITE = 'https://www.vernacularltd.com';
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const who = (email) => (email ? email.split('@')[0].replace(/^./, (c) => c.toUpperCase()) : '');
function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
const stateOf = (r) => (!r.live ? ['Not published yet', 'a-review']
  : !same(r.doc, r.live) ? ['Changes not live yet', 'a-review']
  : r.live.open === false ? ['Closed', 'a-draft'] : ['Live', 'a-live']);
const noAccess = (e) => (/permission|denied|42501/i.test(e.message) ? "You don't have access to forms. Ask an admin to tick Edits links for you under Team access." : e.message);

export default function Forms({ api, menuButton, switcher }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get('form'));
  const [naming, setNaming] = useState(null); // the title typed for a new form
  const [busy, setBusy] = useState(false);

  const load = () => api.forms.list().then(setRows).catch((e) => setErr(noAccess(e)));
  useEffect(() => { load(); }, [api]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (id) => {
    setOpen(id);
    const u = new URL(window.location.href);
    if (id) u.searchParams.set('form', id); else u.searchParams.delete('form');
    window.history.replaceState(null, '', u);
    if (!id) load();
  };

  const create = async (e) => {
    e.preventDefault();
    const title = naming.trim();
    if (!title) return;
    setBusy(true); setErr('');
    const taken = new Set((rows || []).map((r) => r.slug));
    const base = slugify(title) || 'form';
    let slug = RESERVED.includes(base) || base.length < 2 ? `${base}-form` : base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    try {
      const doc = { ...blankForm(), title, campaign: title };
      const r = await api.forms.create({ slug, doc });
      setNaming(null);
      go(r.id);
    } catch (x) { setErr(`Couldn't make the form: ${noAccess(x)}`); }
    setBusy(false);
  };

  if (open) return <FormEditor api={api} id={open} menuButton={menuButton} onBack={() => go(null)} onGone={() => go(null)} />;

  return (
    <main className="tm-main tm-padded lk-desk">
      <header className="tm-head">
        {menuButton}
        <h1>Links</h1>
        <div className="tm-head-actions">
          <button type="button" className="tm-btn tm-btn-dark" onClick={() => setNaming('')}>New form</button>
        </div>
      </header>
      {switcher}
      {err && <p className="tm-error" role="alert">{err}</p>}
      {naming !== null && (
        <form className="fo-new" onSubmit={create}>
          <label className="fx-field"><span>What is the form for?</span>
            <input autoFocus value={naming} maxLength={80} onChange={(e) => setNaming(e.target.value)} placeholder="Claim your 13th Month" />
          </label>
          <small className="lk-desk-help">Its web address comes from this: vernacularltd.com/{slugify(naming) || '…'}. You can change it before it goes live.</small>
          <div className="in-row">
            <button type="submit" className="tm-btn tm-btn-dark" disabled={busy || !naming.trim()}>{busy ? 'Making it…' : 'Make the form'}</button>
            <button type="button" className="tm-btn" onClick={() => setNaming(null)}>Cancel</button>
          </div>
        </form>
      )}
      {!rows && !err && <p className="tm-empty">Opening forms…</p>}
      {rows && !rows.length && naming === null && <p className="tm-empty">No forms yet. Make the first one with New form.</p>}
      {rows && rows.length > 0 && (
        <div className="tm-table-wrap">
          <table className="tm-table fo-table">
            <thead><tr><th>Form</th><th>Address</th><th>Status</th><th>Last published</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const [word, cls] = stateOf(r);
                return (
                  <tr key={r.id} className="fo-row" onClick={() => go(r.id)}>
                    <td><button type="button" className="fo-open" onClick={(e) => { e.stopPropagation(); go(r.id); }}>{r.doc?.title || 'Untitled form'}</button>
                      <small>{(r.doc?.questions || []).length} questions, answers go to {KINDS[r.doc?.kind] || 'Creators'}</small></td>
                    <td className="fo-addr">vernacularltd.com/{r.slug}</td>
                    <td><span className={`tm-status ${cls}`}>{word}</span></td>
                    <td className="fo-when">{r.published_at ? `${ago(r.published_at)}${r.published_by ? ` by ${who(r.published_by)}` : ''}` : 'Never'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="lk-desk-help fo-foot">Answers from every form arrive in Enquiries, marked with the campaign name, and the team gets the usual email. The private page vernacularltd.com/responses puts each form's answers together.</p>
    </main>
  );
}

function FormEditor({ api, id, menuButton, onBack, onGone }) {
  const [row, setRow] = useState(null);
  const [doc, setDoc] = useState(null);
  const [slug, setSlug] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState('saved');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [addType, setAddType] = useState('short');
  const timer = useRef(null);
  const latest = useRef(null);
  const frame = useRef(null);
  const ready = useRef(false);

  useEffect(() => {
    api.forms.get(id).then((r) => { setRow(r); setDoc(r.doc || {}); setSlug(r.slug); })
      .catch((e) => setErr(/0 rows|not found|PGRST116/i.test(e.message) ? 'This form was deleted.' : `The form couldn't load: ${noAccess(e)}`));
  }, [api, id]);

  // send the form to the preview frame whenever it changes
  const post = (d, s) => { if (ready.current) frame.current?.contentWindow?.postMessage({ type: 'form-preview', doc: d, slug: s }, window.location.origin); };
  useEffect(() => {
    const onMsg = (e) => { if (e.origin === window.location.origin && e.data?.type === 'form-preview-ready') { ready.current = true; post(latest.current?.doc || doc, latest.current?.slug || slug); } };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (doc) post(doc, slug); }, [doc, slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!doc) {
    return (
      <main className="tm-main">
        <header className="tm-head">{menuButton}<h1>Forms</h1></header>
        <button type="button" className="tm-link" onClick={onBack}>All forms</button>
        {err ? <p className="tm-error" role="alert">{err}</p> : <p className="tm-empty">Opening the form…</p>}
      </main>
    );
  }

  const published = !!row.published_at;
  const slugBad = !slugOk(slug);
  // save a moment after typing stops; the address only saves when it can be used
  const save = (nextDoc, nextSlug) => {
    latest.current = { doc: nextDoc, slug: nextSlug };
    setSaving('waiting'); setNote('');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const { doc: d, slug: s } = latest.current;
      const patch = { doc: d, ...(!published && slugOk(s) && s !== row.slug ? { slug: s } : {}) };
      setSaving('saving');
      api.forms.save(id, patch).then((r) => { setRow(r); setSaving(same(latest.current.doc, r.doc) ? 'saved' : 'waiting'); })
        .catch((e) => { setSaving('failed'); setNote(/duplicate|unique|23505/i.test(e.message) ? 'Another form already uses that address. Pick a different one.' : `Couldn't save: ${e.message}`); });
    }, 900);
  };
  const change = (next) => { setDoc(next); save(next, slug); };
  const set = (patch) => change({ ...doc, ...patch });
  const setIn = (key, patch) => set({ [key]: { ...(doc[key] || {}), ...patch } });
  const qs = doc.questions || [];
  const setQ = (i, patch) => set({ questions: qs.map((q, j) => (j === i ? { ...q, ...patch } : q)) });
  const moveQ = (i, by) => { const n = [...qs]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x); set({ questions: n }); };
  const dropQ = (i) => set({ questions: qs.filter((_, j) => j !== i) });
  const retype = (i, type) => {
    const q = qs[i];
    setQ(i, { type, ...(HAS_OPTIONS.has(type) && !q.options?.length ? { options: ['', ''] } : {}), ...(type === 'agree' ? { key: undefined } : {}) });
  };

  const issues = [...problems(doc), ...(slugBad ? ['the web address needs fixing'] : [])];
  const changed = !same(doc, row.live);
  const [stateWord, stateCls] = stateOf({ ...row, doc });
  const url = `${SITE}/${row.slug}`;
  const usedKeys = new Set(qs.map((q) => q.key).filter(Boolean));

  const publish = async () => {
    setBusy(true); setNote('');
    clearTimeout(timer.current);
    try {
      const patch = { doc, live: doc, ...(!published && slug !== row.slug ? { slug } : {}) };
      const r = await api.forms.publish(id, patch);
      setRow(r); setSlug(r.slug); setSaving('saved');
      setNote(`Published. ${SITE.replace('https://www.', '')}/${r.slug} has your changes now.`);
    } catch (e) { setNote(`Couldn't publish: ${e.message}`); }
    setBusy(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setNote('Link copied.'); } catch { setNote(url); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete "${doc.title || 'this form'}"? ${published ? 'Its page goes offline and the address stops working. ' : ''}Answers already sent stay in Enquiries.`)) return;
    try { await api.forms.remove(id); onGone(); } catch (e) { setNote(`Couldn't delete: ${e.message}`); }
  };

  const saveWord = { saved: 'Saved', waiting: 'Editing…', saving: 'Saving…', failed: "Couldn't save" }[saving];

  return (
    <main className="tm-main tm-padded lk-desk">
      <header className="tm-head">
        {menuButton}
        <h1>{doc.title || 'Untitled form'}</h1>
        <span className="tm-count" aria-live="polite">{saveWord}</span>
        <div className="tm-head-actions">
          <button type="button" className="tm-btn" onClick={copy} disabled={!published}>Copy page link</button>
          {published && <a className="tm-btn" href={`/${row.slug}`} target="_blank" rel="noreferrer">View live page</a>}
          <button type="button" className="tm-btn tm-btn-dark" onClick={publish} disabled={busy || !changed || issues.length > 0 || saving === 'failed'}>
            {busy ? 'Publishing…' : 'Publish changes'}
          </button>
        </div>
      </header>
      <button type="button" className="tm-link fo-back" onClick={onBack}>← All forms</button>

      <div className="lk-desk-state">
        <span className={`tm-status ${stateCls}`}>{stateWord}</span>
        <span className="lk-desk-meta">
          {row.published_at ? `Last published ${ago(row.published_at)}${row.published_by ? ` by ${who(row.published_by)}` : ''}.` : 'Not on the site yet.'}
          {changed && published ? ' Your edits are saved here; publish to put them on the live page.' : ''}
        </span>
        {note && <span className="lk-desk-note" role="status">{note}</span>}
      </div>
      {issues.length > 0 && <div className="tm-error lk-desk-problems" role="alert">Fix these to publish: {issues.join('; ')}.</div>}

      <div className="lk-desk-grid fo-grid">
        <div className="lk-desk-form">
          <section>
            <h2>Page</h2>
            <label className="fx-field"><span>Title</span>
              <input value={doc.title || ''} maxLength={80} onChange={(e) => set({ title: e.target.value })} placeholder="Claim Your 13th Month." />
            </label>
            <label className="fx-field"><span>Intro<i>{(doc.intro || '').length}/400</i></span>
              <textarea rows={3} maxLength={400} value={doc.intro || ''} onChange={(e) => set({ intro: e.target.value })} placeholder="Who it's for and what happens next." />
            </label>
            <div className="fo-two">
              <label className="fx-field"><span>Button under the intro</span>
                <input value={doc.cta || ''} maxLength={30} onChange={(e) => set({ cta: e.target.value })} placeholder="Let's Begin" />
              </label>
              <label className="fx-field"><span>Big text in the picture<i>Optional</i></span>
                <input value={doc.mark || ''} maxLength={4} onChange={(e) => set({ mark: e.target.value })} placeholder="13" />
              </label>
              <label className="fx-field"><span>Colour</span>
                <select value={doc.colour || 'purple'} onChange={(e) => set({ colour: e.target.value })}>
                  {Object.entries(COLOUR_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className={`fx-field${slugBad ? ' bad' : ''}`}><span>Web address{published ? <i>Fixed once published</i> : null}</span>
                <div className="fo-slug"><b>vernacularltd.com/</b>
                  <input value={slug} disabled={published} maxLength={60} aria-invalid={slugBad || undefined}
                    onChange={(e) => { const s = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'); setSlug(s); save(doc, s); }} />
                </div>
                {slugBad && <small className="lk-desk-bad">Use lowercase letters, numbers and dashes{RESERVED.includes(slug) ? ', and not the name of a page the site already has' : ''}.</small>}
              </label>
            </div>
          </section>

          <section>
            <h2>Beside the form</h2>
            <label className="fx-field"><span>Heading</span>
              <input value={doc.side?.heading || ''} maxLength={60} onChange={(e) => setIn('side', { heading: e.target.value })} placeholder="Tell Us About You." />
            </label>
            <label className="fx-field"><span>Text<i>Optional</i></span>
              <textarea rows={2} maxLength={300} value={doc.side?.body || ''} onChange={(e) => setIn('side', { body: e.target.value })} />
            </label>
            <div className="fo-two">
              <label className="fx-field"><span>Note heading<i>Optional</i></span>
                <input value={doc.side?.nudgeTitle || ''} maxLength={60} onChange={(e) => setIn('side', { nudgeTitle: e.target.value })} placeholder="Selected creators only." />
              </label>
              <label className="fx-field"><span>Note text<i>Optional</i></span>
                <input value={doc.side?.nudgeBody || ''} maxLength={200} onChange={(e) => setIn('side', { nudgeBody: e.target.value })} />
              </label>
            </div>
          </section>

          <section>
            <h2>Questions</h2>
            <p className="lk-desk-help">In the order people see them. “File in /team as” puts an answer in the matching column in Enquiries, so you can search and sort by it.</p>
            <ol className="lk-desk-list fo-qs">
              {qs.map((q, i) => (
                <li key={q.id} className="lk-desk-item">
                  <span className="fo-num" aria-hidden="true">{i + 1}</span>
                  <div className="lk-desk-fields">
                    <label className="fx-field"><span>{q.type === 'agree' ? 'What they agree to' : 'Question'}</span>
                      <input value={q.label || ''} maxLength={160} onChange={(e) => setQ(i, { label: e.target.value })}
                        placeholder={q.type === 'agree' ? 'I agree that Vernacular may contact me.' : 'What would you like to ask?'} />
                    </label>
                    <label className="fx-field"><span>Answer type</span>
                      <select value={q.type} onChange={(e) => retype(i, e.target.value)}>
                        {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </label>
                    {q.type !== 'agree' && (
                      <label className="fx-field"><span>File in /team as<i>Optional</i></span>
                        <select value={q.key || ''} onChange={(e) => setQ(i, { key: e.target.value || undefined })}>
                          <option value="">Not filed, just kept with the answers</option>
                          {Object.entries(KEYS).map(([k, v]) => <option key={k} value={k} disabled={usedKeys.has(k) && q.key !== k}>{v}</option>)}
                        </select>
                      </label>
                    )}
                    {HAS_PLACEHOLDER.has(q.type) && (
                      <label className="fx-field fo-wide"><span>Example text in the box<i>Optional</i></span>
                        <input value={q.placeholder || ''} maxLength={120} onChange={(e) => setQ(i, { placeholder: e.target.value })} />
                      </label>
                    )}
                    {HAS_OPTIONS.has(q.type) && (
                      <label className="fx-field fo-wide"><span>Options<i>One per line</i></span>
                        <textarea rows={Math.min(9, Math.max(3, (q.options || []).length + 1))} value={(q.options || []).join('\n')}
                          onChange={(e) => setQ(i, { options: e.target.value.split('\n').slice(0, 30) })} placeholder={'Instagram\nTikTok\nYouTube'} />
                      </label>
                    )}
                    <div className="lk-desk-checks">
                      <label><input type="checkbox" className="tm-tick" checked={!!q.required} onChange={(e) => setQ(i, { required: e.target.checked })} /> {q.type === 'agree' ? 'Must be ticked' : 'Must be answered'}</label>
                      {q.type === 'many' && <label><input type="checkbox" className="tm-tick" checked={!!q.other} onChange={(e) => setQ(i, { other: e.target.checked })} /> Add “Other”, with a box to say what</label>}
                    </div>
                  </div>
                  <div className="lk-desk-order">
                    <button type="button" className="tm-btn" onClick={() => moveQ(i, -1)} disabled={i === 0} aria-label={`Move question ${i + 1} up`} title="Move up">↑</button>
                    <button type="button" className="tm-btn" onClick={() => moveQ(i, 1)} disabled={i === qs.length - 1} aria-label={`Move question ${i + 1} down`} title="Move down">↓</button>
                    <button type="button" className="tm-btn lk-desk-remove" onClick={() => dropQ(i)} aria-label={`Remove question ${i + 1}`}>Remove</button>
                  </div>
                </li>
              ))}
            </ol>
            {!qs.length && <p className="tm-empty">No questions yet. Add the first one.</p>}
            <div className="in-row fo-add">
              <select value={addType} onChange={(e) => setAddType(e.target.value)} aria-label="Type of question to add">
                {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button type="button" className="tm-btn tm-btn-dark" onClick={() => set({ questions: [...qs, blankQuestion(addType)] })} disabled={qs.length >= 30}>Add a question</button>
            </div>
          </section>

          <section>
            <h2>After someone sends it</h2>
            <label className="fx-field"><span>Thank-you heading</span>
              <input value={doc.done?.title || ''} maxLength={80} onChange={(e) => setIn('done', { title: e.target.value })} placeholder="You're In. Thanks For Applying." />
            </label>
            <label className="fx-field"><span>Thank-you text</span>
              <textarea rows={2} maxLength={300} value={doc.done?.body || ''} onChange={(e) => setIn('done', { body: e.target.value })} />
            </label>
            <label className="fx-field"><span>Line about privacy, under the Submit button<i>A link to the privacy policy follows it</i></span>
              <input value={doc.privacy || ''} maxLength={160} onChange={(e) => set({ privacy: e.target.value })} />
            </label>
          </section>

          <section>
            <h2>Settings</h2>
            <div className="fo-two">
              <label className="fx-field"><span>Answers go to</span>
                <select value={doc.kind || 'creator'} onChange={(e) => set({ kind: e.target.value })}>
                  {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>Enquiries, {v}</option>)}
                </select>
              </label>
              <label className="fx-field"><span>Campaign name<i>Shown with each answer</i></span>
                <input value={doc.campaign || ''} maxLength={80} onChange={(e) => set({ campaign: e.target.value })} placeholder="13th Month challenge" />
              </label>
            </div>
            <div className="lk-desk-checks">
              <label><input type="checkbox" className="tm-tick" checked={doc.open !== false} onChange={(e) => set({ open: e.target.checked })} /> Taking answers</label>
            </div>
            {doc.open === false && (
              <label className="fx-field"><span>What the page says while closed</span>
                <input value={doc.closedNote || ''} maxLength={200} onChange={(e) => set({ closedNote: e.target.value })} />
              </label>
            )}
            <p className="lk-desk-help">Untick Taking answers and publish to close the form. The page stays up and shows the closed message.</p>
            <div className="in-row"><button type="button" className="tm-btn lk-desk-remove" onClick={remove}>Delete this form</button></div>
          </section>
        </div>

        <aside className="lk-desk-preview" aria-label="Preview of the form page">
          <h2>Preview</h2>
          <div className="lk-desk-phone fo-phone">
            <iframe ref={frame} src="/forms/preview" title="Preview of the form page" tabIndex={-1} />
          </div>
          <p className="lk-desk-help">{`vernacularltd.com/${slugOk(slug) ? slug : row.slug}`}</p>
        </aside>
      </div>
    </main>
  );
}
