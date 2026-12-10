// Insights: write an article from the site's own building blocks, preview it exactly as it will
// look, send it to Mary for review, and publish it when it's approved.
// The rules live in the database (supabase/insights.sql); emails and publishing in api/insights.js.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ago, fmtDate, who, useUrlId } from './shared.js';
import { readingMinutes, missing } from '../insights/render.js';
import {
  AUDIENCE, KINDS, BLOCKS, GROUPS, LINKS, newBlock, blankDoc, slugFrom, sameDoc,
  COMPOSITIONS, GROUNDS, OBJECT_NAMES, STARTER, previewSvg, specKey, illustrationPrompt, preparePicture, exportCover, accentOf,
} from './insightsKit.js';
import { objectSvg } from './covers.js';
import './insights-desk.css';

const STATUS = { draft: 'Draft', review: 'In review', changes: 'Changes asked', approved: 'Approved' };
const FILTERS = [['all', 'All'], ['mine', 'Needs me'], ['draft', 'Drafts'], ['review', 'In review'], ['live', 'Live']];

// where an article stands, for the list and the editor's header
function standing(a) {
  const changed = a.live && !sameDoc(a.doc, a.live);
  if (a.live && !changed) return { word: 'Live', cls: 'a-live' };
  const word = STATUS[a.status];
  return { word: a.live ? `Live, ${word.toLowerCase()} edits` : word, cls: `a-${a.status}` };
}
const headlineOf = (a) => (a.doc?.headline || '').replace(/\*+/g, '') || 'Untitled article';
const previewUrl = (a) => `${window.location.origin}/insights/preview/${a.preview_token}`;

export default function Insights({ api, me, rights, menuButton }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState(rights.approve ? 'mine' : 'all');
  const [openId, setOpenId] = useUrlId();
  const [busy, setBusy] = useState(false);

  const load = async () => { try { setRows(await api.insights.list()); setError(''); } catch (e) { setError(e.message); } };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    setBusy(true); setError('');
    try {
      const doc = blankDoc(me.user_metadata?.full_name || '');
      const r = await api.insights.create({ slug: `draft-${Math.random().toString(36).slice(2, 8)}`, doc });
      setRows((rs) => [r, ...(rs || [])]);
      setOpenId(r.id);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const needsMe = (a) => (rights.approve ? a.status === 'review' : ['changes', 'approved'].includes(a.status) && (a.created_by === me.email || a.submitted_by === me.email) && !(a.live && sameDoc(a.doc, a.live)));
  const shown = useMemo(() => (rows || []).filter((a) => ({
    all: true, mine: needsMe(a), draft: ['draft', 'changes'].includes(a.status) && !a.live, review: a.status === 'review', live: !!a.live,
  }[filter])), [rows, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  if (openId) {
    return <Editor key={openId} api={api} me={me} rights={rights} id={openId} menuButton={menuButton}
      onBack={() => { setOpenId(null); load(); }} onDeleted={() => { setOpenId(null); load(); }} />;
  }

  const waiting = (rows || []).filter(needsMe).length;
  return (
    <main className="tm-main">
      <header className="tm-head">
        {menuButton}
        <h1>Insights</h1>
        <span className="tm-count">{rows ? `${shown.length} of ${rows.length}` : ''}</span>
        <div className="tm-head-actions">
          <a className="tm-btn" href="/insights" target="_blank" rel="noreferrer">View the site</a>
          <button type="button" className="tm-btn tm-btn-dark" onClick={create} disabled={busy}>New article</button>
        </div>
      </header>

      <div className="tm-filters">
        <div className="tm-chips" role="group" aria-label="Show">
          {FILTERS.map(([k, label]) => (
            <button key={k} type="button" className={`tm-chip${filter === k ? ' on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {k === 'mine' ? (rights.approve ? 'Waiting for you' : 'Needs you') : label}{k === 'mine' && waiting > 0 ? ` (${waiting})` : ''}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="tm-error" role="alert">{error}</p>}
      {!rows && !error && <p className="tm-empty">Loading articles…</p>}
      {rows && !shown.length && (
        <div className="tm-empty">
          <p>{rows.length ? (filter === 'mine' ? 'Nothing is waiting for you.' : 'Nothing here right now.') : 'No articles yet.'}</p>
          {!rows.length && <button type="button" className="tm-btn tm-btn-dark" onClick={create} disabled={busy}>Write the first one</button>}
        </div>
      )}
      {rows && shown.length > 0 && (
        <div className="tm-table-wrap">
          <table className="tm-table in-table">
            <thead><tr><th scope="col">Article</th><th scope="col">For</th><th scope="col">Status</th><th scope="col">Last change</th></tr></thead>
            <tbody>
              {shown.map((a) => {
                const s = standing(a);
                return (
                  <tr key={a.id} onClick={() => setOpenId(a.id)}>
                    <td className="tm-name">
                      <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(a.id); }}>{headlineOf(a)}</button>
                      <small>{a.doc?.author?.name || who(a.created_by)}{a.live ? ` · /insights/${a.slug}` : ''}</small>
                    </td>
                    <td><span className="in-aud" data-aud={a.doc?.audience}>{AUDIENCE.find(([k]) => k === a.doc?.audience)?.[1] || 'Brands'}</span></td>
                    <td><span className={`tm-status ${s.cls}`}>{s.word}</span></td>
                    <td className="tm-when" title={fmtDate(a.updated_at)}>{ago(a.updated_at)}{a.updated_by ? ` by ${who(a.updated_by)}` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

// ── The editor ──────────────────────────────────────────────────────────────────────────────
function Editor({ api, me, rights, id, menuButton, onBack, onDeleted }) {
  const [art, setArt] = useState(null);
  const [doc, setDoc] = useState(null);
  const [slug, setSlug] = useState('');
  const [tab, setTab] = useState('write');
  const [save, setSave] = useState('saved'); // saved | dirty | saving | error
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [events, setEvents] = useState([]);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [slugErr, setSlugErr] = useState('');
  const timer = useRef(0);
  const latest = useRef({});
  latest.current = { doc, slug, art };

  const loadEvents = () => api.insights.events(id).then(setEvents).catch(() => {});
  useEffect(() => {
    api.insights.get(id).then((a) => { setArt(a); setDoc(a.doc); setSlug(a.slug); }).catch((e) => setErr(e.message));
    loadEvents();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // save a moment after each change, and before leaving
  const flush = async () => {
    clearTimeout(timer.current);
    const { doc: d, slug: s, art: a } = latest.current;
    if (!a || (sameDoc(d, a.doc) && s === a.slug)) { setSave('saved'); return a; }
    setSave('saving');
    try {
      let nextSlug = s;
      if (s !== a.slug && await api.insights.slugTaken(s, a.id)) { setSlugErr('Another article already uses this address. Change it a little.'); nextSlug = a.slug; } else setSlugErr('');
      let d2 = d;
      // redraw the cover pictures when what's on the cover changed
      if (d.cover?.mode === 'build' && d.cover.drawn !== specKey(d)) {
        const ready = coverReady(d);
        if (ready) {
          const { hero, og } = await exportCover(d);
          const [src, ogUrl] = await Promise.all([api.insights.upload(hero, 'cover.jpg'), api.insights.upload(og, 'share.jpg')]);
          d2 = { ...d, cover: { ...d.cover, src, og: ogUrl, drawn: specKey(d) } };
          setDoc((cur) => (cur === d ? d2 : { ...cur, cover: { ...cur.cover, src, og: ogUrl, drawn: specKey(d) } }));
        }
      }
      const next = await api.insights.update(a.id, { doc: d2, slug: nextSlug });
      setArt(next);
      setSave(sameDoc(latest.current.doc, next.doc) ? 'saved' : 'dirty');
      if (next.status !== a.status) loadEvents();
      return next;
    } catch (e) { setSave('error'); setErr(`Not saved: ${e.message}`); return null; }
  };
  const change = (fn) => {
    setDoc((d) => { const n = typeof fn === 'function' ? fn(d) : fn; return n; });
    setSave('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 1200);
  };
  useEffect(() => {
    const warn = (e) => { if (save !== 'saved') { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [save]);
  useEffect(() => () => clearTimeout(timer.current), []);

  // while it isn't live, the web address follows the headline until someone sets it by hand
  useEffect(() => {
    if (!doc || art?.live || doc.slugSet) return;
    const s = slugFrom(doc.headline);
    if (doc.headline?.trim() && s !== slug) setSlug(s);
  }, [doc?.headline]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!art || !doc) {
    return (
      <main className="tm-main">
        <header className="tm-head">{menuButton}<button type="button" className="tm-btn" onClick={onBack}>All articles</button></header>
        {err ? <p className="tm-error" role="alert">{err}</p> : <p className="tm-empty">Opening the article…</p>}
      </main>
    );
  }

  const set = (k) => (v) => change((d) => ({ ...d, [k]: v }));
  const st = standing({ ...art, doc });
  const isLive = !!art.live;
  const unchangedLive = isLive && sameDoc(doc, art.live);
  const gaps = missing(doc);

  const run = async (label, fn) => {
    setBusy(label); setErr(''); setNote('');
    try { await fn(); } catch (e) { setErr(e.message); }
    setBusy('');
  };
  const back = async () => { await flush(); onBack(); };
  const copyPreview = async () => {
    const saved = await flush();
    try { await navigator.clipboard.writeText(previewUrl(saved || art)); setNote('Preview link copied. Anyone with it can read the draft.'); } catch { window.prompt('Copy the preview link:', previewUrl(art)); }
  };
  const sendForReview = () => run('review', async () => {
    if (gaps.length) throw new Error(`Before review, add ${gaps.join(', ')}.`);
    const saved = await flush();
    if (!saved) return;
    const next = await api.insights.update(art.id, { status: 'review' });
    setArt(next); loadEvents();
    await api.insights.act('review', art.id).catch(() => setNote('Sent for review, but the email to Mary failed. Tell her it is waiting.'));
    setNote((n) => n || 'Sent to Mary for review. You can keep editing; she sees the latest version.');
  });
  const takeBack = () => run('back', async () => { const next = await api.insights.update(art.id, { status: 'draft' }); setArt(next); loadEvents(); });
  const decide = (status) => run(status, async () => {
    const saved = await flush();
    if (!saved) return;
    const next = await api.insights.update(art.id, { status, review_note: status === 'changes' ? reason.trim() || null : null });
    setArt(next); setAsking(false); setReason(''); loadEvents();
    await api.insights.act('decision', art.id).catch(() => {});
    setNote(status === 'approved' ? 'Approved. It can be published now.' : 'Sent back with your note.');
  });
  const publish = () => run('publish', async () => {
    const saved = await flush();
    if (!saved) return;
    if (!window.confirm(isLive ? 'Publish these changes to the live article?' : `Publish it at vernacularltd.com/insights/${saved.slug}?`)) return;
    const out = await api.insights.act('publish', art.id);
    setArt(out.article); setDoc(out.article.doc); loadEvents();
    setNote(out.rebuilt ? 'Published. The site is rebuilding: it will be live in about 2 minutes.' : 'Published, but the site did not rebuild. Ask an admin to check the deploy hook.');
  });
  const unpublish = () => run('unpublish', async () => {
    if (!window.confirm('Take this article off the website? You can publish it again later.')) return;
    const out = await api.insights.act('unpublish', art.id);
    setArt(out.article); loadEvents();
    setNote('Taken off the site. It disappears in about 2 minutes.');
  });
  const remove = () => run('delete', async () => {
    if (!window.confirm(`Delete "${headlineOf({ doc })}"? It can't be undone.`)) return;
    clearTimeout(timer.current);
    await api.insights.remove(art.id);
    onDeleted();
  });

  const saveWord = { saved: 'Saved', dirty: 'Editing…', saving: 'Saving…', error: 'Not saved' }[save];
  const mine = art.created_by === me.email || art.submitted_by === me.email;

  return (
    <main className="tm-main in-main">
      <header className="tm-head in-head">
        {menuButton}
        <button type="button" className="tm-btn" onClick={back}>All articles</button>
        <h1 title={headlineOf({ doc })}>{headlineOf({ doc })}</h1>
        <span className={`tm-status ${st.cls}`}>{st.word}</span>
        <span className="tm-count" aria-live="polite">{saveWord}</span>
        <div className="tm-head-actions">
          <button type="button" className="tm-btn" onClick={copyPreview}>Copy preview link</button>
          {['draft', 'changes'].includes(art.status) && !unchangedLive && (
            <button type="button" className="tm-btn tm-btn-dark" onClick={sendForReview} disabled={!!busy}>{busy === 'review' ? 'Sending…' : 'Send for review'}</button>
          )}
          {art.status === 'review' && !rights.approve && (
            <button type="button" className="tm-btn" onClick={takeBack} disabled={!!busy}>Take it back</button>
          )}
          {art.status === 'review' && rights.approve && (<>
            <button type="button" className="tm-btn" onClick={() => setAsking((v) => !v)} disabled={!!busy} aria-expanded={asking}>Ask for changes</button>
            <button type="button" className="tm-btn tm-btn-dark" onClick={() => decide('approved')} disabled={!!busy}>{busy === 'approved' ? 'Approving…' : 'Approve'}</button>
          </>)}
          {art.status === 'approved' && !unchangedLive && (
            <button type="button" className="tm-btn tm-btn-dark" onClick={publish} disabled={!!busy || gaps.length > 0}>{busy === 'publish' ? 'Publishing…' : isLive ? 'Publish changes' : 'Publish'}</button>
          )}
          {isLive && <a className="tm-btn" href={`/insights/${art.slug}`} target="_blank" rel="noreferrer">View live</a>}
        </div>
      </header>

      {asking && (
        <form className="in-ask" onSubmit={(e) => { e.preventDefault(); decide('changes'); }}>
          <label className="fx-field"><span>What needs to change?</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} autoFocus placeholder="Be specific: which part, and what you'd like instead." /></label>
          <div className="in-ask-acts">
            <button type="button" className="tm-btn" onClick={() => setAsking(false)}>Cancel</button>
            <button type="submit" className="tm-btn tm-btn-dark" disabled={!reason.trim() || !!busy}>Send it back</button>
          </div>
        </form>
      )}
      {art.status === 'changes' && art.review_note && (
        <div className="in-callout" role="note"><b>{who(art.reviewed_by)} asked for changes</b><p>{art.review_note}</p></div>
      )}
      {art.status === 'review' && !rights.approve && <p className="in-state">Waiting for Mary. You can keep editing; she sees the latest version.</p>}
      {art.status === 'approved' && !unchangedLive && <p className="in-state">{isLive ? 'Approved. Publish to update the live article.' : 'Approved by Mary. Publish it whenever you are ready.'} Edits from now on need approving again.</p>}
      {err && <p className="tm-error" role="alert">{err}</p>}
      {note && <p className="in-note" role="status">{note}</p>}

      <div className="in-layout">
        <div className="in-edit">
          <div className="in-tabs" role="tablist" aria-label="Article">
            {[['write', 'Write'], ['cover', 'Cover'], ['details', 'Details and search'], ['history', 'History']].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {l}{k === 'cover' && !doc.cover?.src && !coverReady(doc) ? <i className="in-dot" title="Needs a cover" /> : null}
              </button>
            ))}
          </div>

          {tab === 'write' && <Write doc={doc} change={change} set={set} api={api} />}
          {tab === 'cover' && <CoverTab doc={doc} change={change} api={api} />}
          {tab === 'details' && <Details doc={doc} set={set} change={change} slug={slug} setSlug={(s) => { setSlug(s); change((d) => ({ ...d, slugSet: true })); }} live={isLive} slugErr={slugErr} />}
          {tab === 'history' && <History art={art} events={events} />}

          <div className="in-foot">
            {!isLive && <button type="button" className="tm-delete" onClick={remove} disabled={!!busy}>Delete article</button>}
            {isLive && (rights.approve || mine) && <button type="button" className="tm-link" onClick={unpublish} disabled={!!busy}>Take it off the site</button>}
          </div>
        </div>

        <LivePreview doc={doc} slug={slug} />
      </div>
    </main>
  );
}

// is there enough to draw the cover?
function coverReady(doc) {
  const c = doc.cover || {};
  if (c.mode === 'upload') return !!c.src;
  const s = c.spec || {};
  return { scene: !!s.art, feed: !!s.person || (s.posts || []).some((p) => p.title?.trim()), spotlight: !!s.photo, statement: !!s.phrase?.trim(), measure: !!s.figure?.trim(), chorus: true, object: true }[s.comp || 'scene'];
}

// ── Text fields with **bold**, *italic* and [links](address) ─────────────────────────────────
function wrap(el, before, after, fallback) {
  const { selectionStart: a, selectionEnd: b, value } = el;
  const mid = value.slice(a, b) || fallback;
  return { value: value.slice(0, a) + before + mid + after + value.slice(b), caret: [a + before.length, a + before.length + mid.length] };
}
function Txt({ value, onChange, rich = true, big = false, rows = 1, placeholder, label, maxLength = 6000, onSlash }) {
  const ref = useRef(null);
  const grow = () => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; } };
  useEffect(grow, [value]);
  const apply = (kind) => {
    const el = ref.current;
    let out;
    if (kind === 'b') out = wrap(el, '**', '**', 'bold text');
    else if (kind === 'i') out = wrap(el, '*', '*', 'italic text');
    else {
      const url = window.prompt('Link to (a page on our site like /contact, or a full web address):', 'https://');
      if (!url || url === 'https://') return;
      out = wrap(el, '[', `](${url.trim()})`, 'link text');
    }
    onChange(out.value);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(...out.caret); });
  };
  const onKey = (e) => {
    if (!rich || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'b' || k === 'i' || k === 'k') { e.preventDefault(); apply(k === 'k' ? 'a' : k); }
  };
  return (
    <div className={`in-txt${big ? ' big' : ''}`}>
      <textarea ref={ref} value={value || ''} rows={rows} placeholder={placeholder} aria-label={label} maxLength={maxLength}
        onChange={(e) => { if (onSlash && e.target.value === '/') { onSlash(); return; } onChange(e.target.value); }} onKeyDown={onKey} onInput={grow} />
      {rich && (
        <span className="in-fmt" aria-label="Formatting">
          <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); apply('b'); }} title="Bold (Ctrl+B)"><b>B</b></button>
          <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); apply('i'); }} title="Italic (Ctrl+I)"><i>I</i></button>
          <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); apply('a'); }} title="Link (Ctrl+K)">Link</button>
        </span>
      )}
    </div>
  );
}
const Field = ({ label, hint, children }) => <label className="fx-field in-field"><span>{label}{hint && <i>{hint}</i>}</span>{children}</label>;

// ── Write: the header and the blocks ─────────────────────────────────────────────────────────
function Write({ doc, change, set, api }) {
  const [menuAt, setMenuAt] = useState(null); // index to insert at
  const blocks = doc.blocks || [];
  const setBlocks = (fn) => change((d) => ({ ...d, blocks: fn(d.blocks || []) }));
  const patch = (bid, p) => setBlocks((bs) => bs.map((b) => (b.id === bid ? { ...b, ...p } : b)));
  const insert = (at, type) => { setBlocks((bs) => [...bs.slice(0, at), newBlock(type), ...bs.slice(at)]); setMenuAt(null); };
  const move = (i, by) => setBlocks((bs) => { const n = [...bs]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x); return n; });
  const drop = (i) => setBlocks((bs) => bs.filter((_, j) => j !== i));
  const replaceEmpty = (i, type) => { setBlocks((bs) => bs.map((b, j) => (j === i ? newBlock(type) : b))); setMenuAt(null); };

  return (
    <div className="in-write">
      <section className="in-top" aria-label="Headline and short answer">
        <Txt big value={doc.headline} onChange={set('headline')} placeholder="Headline" label="Headline" maxLength={180} rich={false} />
        <div className="in-qa">
          <Field label="The reader's question" hint="Shown as their message bubble"><Txt value={doc.question} onChange={set('question')} placeholder="Why does our feed go quiet after every sale?" maxLength={160} rich={false} /></Field>
          <Field label="The short answer" hint="One or two sentences"><Txt value={doc.answer} onChange={set('answer')} placeholder="Answer it plainly, in under 25 words." maxLength={300} /></Field>
        </div>
      </section>

      <ol className="in-blocks">
        {blocks.map((b, i) => (
          <li key={b.id} className={`in-block t-${b.type}`}>
            <Adder open={menuAt === i} onOpen={() => setMenuAt(menuAt === i ? null : i)} onPick={(t) => insert(i, t)} />
            <div className="in-block-head">
              <span>{BLOCKS[b.type]?.label}</span>
              <span className="in-block-tools">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" title="Move up">↑</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === blocks.length - 1} aria-label="Move down" title="Move down">↓</button>
                <button type="button" onClick={() => drop(i)} aria-label={`Remove this ${BLOCKS[b.type]?.label.toLowerCase()}`} title="Remove">×</button>
              </span>
            </div>
            <BlockFields b={b} patch={(p) => patch(b.id, p)} api={api} onSlash={b.type === 'p' && !b.text ? () => setMenuAt(`r${i}`) : undefined} />
            {menuAt === `r${i}` && <Menu onPick={(t) => replaceEmpty(i, t)} onClose={() => setMenuAt(null)} />}
          </li>
        ))}
      </ol>
      <Adder last open={menuAt === blocks.length} onOpen={() => setMenuAt(menuAt === blocks.length ? null : blocks.length)} onPick={(t) => insert(blocks.length, t)} />
      <p className="in-help">Type <kbd>/</kbd> in an empty paragraph to add anything. Leave a blank line between paragraphs. Select words and press <kbd>Ctrl</kbd>+<kbd>B</kbd> for bold, <kbd>I</kbd> for italic, <kbd>K</kbd> for a link.</p>
    </div>
  );
}

function Adder({ open, onOpen, onPick, last }) {
  return (
    <div className={`in-adder${last ? ' last' : ''}${open ? ' open' : ''}`}>
      <button type="button" onClick={onOpen} aria-expanded={open}>{last ? '+ Add' : '+'}</button>
      {open && <Menu onPick={onPick} onClose={onOpen} />}
    </div>
  );
}
function Menu({ onPick, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="in-menu" ref={ref} role="menu">
      {GROUPS.map((g) => (
        <div key={g} className="in-menu-group">
          <p>{g}</p>
          {Object.entries(BLOCKS).filter(([, v]) => v.group === g).map(([k, v]) => (
            <button key={k} type="button" role="menuitem" onClick={() => onPick(k)}><b>{v.label}</b>{v.hint && <small>{v.hint}</small>}</button>
          ))}
        </div>
      ))}
    </div>
  );
}

// a list of items, each a string or a small set of fields
function Items({ items, make, render, addLabel }) {
  return (
    <ol className="in-items">
      {items.map((it, i) => (
        <li key={i}>
          <div className="in-item-body">{render(it, i)}</div>
          <button type="button" className="in-x" onClick={() => items.length > 1 && make(items.filter((_, j) => j !== i))} disabled={items.length < 2} aria-label="Remove">×</button>
        </li>
      ))}
      <li className="in-items-add"><button type="button" className="tm-link" onClick={() => make([...items, typeof items[0] === 'string' ? '' : Object.fromEntries(Object.keys(items[0] || {}).map((k) => [k, '']))])}>{addLabel}</button></li>
    </ol>
  );
}

function LinkPicker({ value, onChange, mid }) {
  const preset = LINKS.find(([u]) => u === value);
  const [other, setOther] = useState(!preset && !!value);
  return (
    <div className="fx-row">
      <Field label="Button goes to">
        <select value={other ? 'other' : value} onChange={(e) => { if (e.target.value === 'other') { setOther(true); onChange(''); } else { setOther(false); onChange(e.target.value); } }}>
          {LINKS.filter(([u]) => mid || u !== '#next-step').map(([u, l]) => <option key={u} value={u}>{l}</option>)}
          <option value="other">Another address…</option>
        </select>
      </Field>
      {other && <Field label="Address"><input value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://… or /page" /></Field>}
    </div>
  );
}

function BlockFields({ b, patch, api, onSlash }) {
  const t = (k, props = {}) => <Txt value={b[k]} onChange={(v) => patch({ [k]: v })} {...props} />;
  switch (b.type) {
    case 'p': return t('text', { rows: 2, placeholder: 'Write, or type / to add a heading, quote, card or picture', label: 'Paragraph', onSlash });
    case 'h2': return (<>{t('text', { placeholder: 'Section heading', label: 'Section heading', rich: false })}
      <label className="iv-check"><input type="checkbox" checked={b.toc !== false} onChange={(e) => patch({ toc: e.target.checked })} /> List it under "In this piece"</label></>);
    case 'h3': return t('text', { placeholder: 'Subheading', label: 'Subheading', rich: false });
    case 'pull': return t('text', { placeholder: 'One line worth repeating', label: 'Pull quote' });
    case 'voice': return (<><Field label="Who said it">{t('label', { rich: false })}</Field><Field label="Quote">{t('text', { placeholder: '"In their words…"' })}</Field></>);
    case 'proof': return (<div className="in-grid">
      <Field label="The number">{t('big', { rich: false, placeholder: '6–12%' })}</Field>
      <Field label="What it is" hint="In bold">{t('lead', { placeholder: 'Average engagement for nano creators,' })}</Field>
      <Field label="The rest, with the source">{t('text', { placeholder: 'against under 3% for macro accounts (source, year).' })}</Field></div>);
    case 'note': return (<><Field label="Title">{t('title', { rich: false })}</Field><Field label="Text">{t('text', { rows: 3 })}</Field></>);
    case 'split': return (<div className="in-split">{['a', 'b'].map((k) => (
      <div key={k}>
        <Field label={k === 'a' ? 'Left figure' : 'Right figure'}><Txt rich={false} value={b[k]?.big} onChange={(v) => patch({ [k]: { ...b[k], big: v } })} placeholder={k === 'a' ? '60%' : '40%'} /></Field>
        <Field label="Title"><Txt rich={false} value={b[k]?.title} onChange={(v) => patch({ [k]: { ...b[k], title: v } })} /></Field>
        <Field label="Text"><Txt value={b[k]?.text} onChange={(v) => patch({ [k]: { ...b[k], text: v } })} rows={2} /></Field>
      </div>))}</div>);
    case 'list': case 'glance': return (<>
      {b.type === 'list' && (
        <div className="in-seg" role="group" aria-label="List style">
          <button type="button" aria-pressed={!b.numbered} onClick={() => patch({ numbered: false })}>Bullets</button>
          <button type="button" aria-pressed={!!b.numbered} onClick={() => patch({ numbered: true })}>Numbers</button>
        </div>
      )}
      <Items items={b.items || ['']} make={(items) => patch({ items })} addLabel="Add a point"
        render={(it, i) => <Txt value={it} onChange={(v) => patch({ items: b.items.map((x, j) => (j === i ? v : x)) })} placeholder={b.type === 'glance' ? 'One short line' : 'A point. **Bold the start** to name it.'} label={`Point ${i + 1}`} />} />
    </>);
    case 'layers': return <Items items={b.items} make={(items) => patch({ items })} addLabel="Add a stage"
      render={(it, i) => (<div className="in-grid2"><Txt rich={false} value={it.title} onChange={(v) => patch({ items: b.items.map((x, j) => (j === i ? { ...x, title: v } : x)) })} placeholder="Before the launch" label="Stage" />
        <Txt value={it.text} onChange={(v) => patch({ items: b.items.map((x, j) => (j === i ? { ...x, text: v } : x)) })} placeholder="What happens" label="What happens" /></div>)} />;
    case 'brief': return <Items items={b.items} make={(items) => patch({ items })} addLabel="Add a line"
      render={(it, i) => (<div className="in-grid2"><Txt rich={false} value={it.label} onChange={(v) => patch({ items: b.items.map((x, j) => (j === i ? { ...x, label: v } : x)) })} placeholder="Audience" label="Label" />
        <Txt value={it.text} onChange={(v) => patch({ items: b.items.map((x, j) => (j === i ? { ...x, text: v } : x)) })} placeholder="Who already shows up in that space?" label="Answer" /></div>)} />;
    case 'faq': return <Items items={b.items} make={(items) => patch({ items })} addLabel="Add a question"
      render={(it, i) => (<><Txt rich={false} value={it.q} onChange={(v) => patch({ items: b.items.map((x, j) => (j === i ? { ...x, q: v } : x)) })} placeholder="The question people ask" label="Question" />
        <Txt value={it.a} onChange={(v) => patch({ items: b.items.map((x, j) => (j === i ? { ...x, a: v } : x)) })} placeholder="The answer" label="Answer" rows={2} /></>)} />;
    case 'mid': case 'end': return (<>
      <Field label={b.type === 'end' ? 'Heading' : 'Bold opening'}>{t('title', { rich: false, placeholder: b.type === 'end' ? 'Ready to build something that lasts?' : 'Ready for briefs that fit your page?' })}</Field>
      <Field label="Text">{t('text', { rows: 2 })}</Field>
      <div className="fx-row"><Field label="Button text">{t('button', { rich: false, placeholder: 'Book a call' })}</Field></div>
      <LinkPicker value={b.link} onChange={(link) => patch({ link })} mid={b.type === 'mid'} />
    </>);
    case 'image': return <PictureField b={b} patch={patch} api={api} />;
    default: return null;
  }
}

function PictureField({ b, patch, api }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = async (file) => {
    if (!file) return;
    setBusy(true); setErr('');
    try {
      const p = await preparePicture(file, { max: 2000, keepPng: true });
      const src = await api.insights.upload(p.blob, `picture.${p.ext}`);
      patch({ src, w: p.w, h: p.h });
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="in-pic">
      {b.src ? <img src={b.src} alt="" /> : <div className="in-pic-empty">No picture yet</div>}
      <div>
        <label className="tm-btn in-file">{busy ? 'Uploading…' : b.src ? 'Replace picture' : 'Choose a picture'}
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => pick(e.target.files[0])} disabled={busy} /></label>
        {err && <p className="tm-error">{err}</p>}
        <Field label="Alt text" hint="What the picture shows, for screen readers and Google"><Txt rich={false} value={b.alt} onChange={(v) => patch({ alt: v })} /></Field>
        <Field label="Caption" hint="Optional"><Txt value={b.caption} onChange={(v) => patch({ caption: v })} /></Field>
        <label className="iv-check"><input type="checkbox" checked={!!b.wide} onChange={(e) => patch({ wide: e.target.checked })} /> Wider than the text on big screens</label>
      </div>
    </div>
  );
}

// ── Cover ───────────────────────────────────────────────────────────────────────────────────
function CoverTab({ doc, change, api }) {
  const cover = doc.cover || { mode: 'build', spec: { comp: 'scene' } };
  const spec = cover.spec || {};
  const comp = spec.comp || 'scene';
  const setCover = (p) => change((d) => ({ ...d, cover: { ...(d.cover || {}), ...p } }));
  const setSpec = (p) => change((d) => ({ ...d, cover: { ...(d.cover || {}), spec: { ...((d.cover || {}).spec || {}), ...p } } }));
  const [moment, setMoment] = useState(spec.moment || '');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const svg = useMemo(() => (cover.mode === 'build' ? previewSvg(doc) : ''), [doc.audience, cover]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (key, file, opts) => {
    if (!file) return;
    setBusy(key); setErr('');
    try {
      const p = await preparePicture(file, opts);
      const url = await api.insights.upload(p.blob, `${key}.${p.ext}`);
      if (key === 'finished') setCover({ src: url, og: '', drawn: '' });
      else if (key.startsWith('photos')) { const i = Number(key.slice(6)); const ph = [...(spec.photos || [])]; ph[i] = url; setSpec({ photos: ph }); }
      else setSpec({ [key]: url });
    } catch (e) { setErr(e.message); }
    setBusy('');
  };
  const fileBtn = (key, label, opts = {}) => (
    <label className="tm-btn in-file">{busy === key ? 'Uploading…' : label}
      <input type="file" accept={opts.keepPng ? 'image/png' : 'image/jpeg,image/png,image/webp'} onChange={(e) => upload(key, e.target.files[0], opts)} disabled={!!busy} /></label>
  );
  const prompt = illustrationPrompt(doc, moment, comp);
  const copyPrompt = async () => { setSpec({ moment }); try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { window.prompt('Copy this:', prompt); } };
  const accent = accentOf(doc.audience);

  return (
    <div className="in-cover">
      <div className="in-seg" role="group" aria-label="How to make the cover">
        <button type="button" aria-pressed={cover.mode !== 'upload'} onClick={() => setCover({ mode: 'build' })}>Build it from our imagery system</button>
        <button type="button" aria-pressed={cover.mode === 'upload'} onClick={() => setCover({ mode: 'upload' })}>Upload a finished cover</button>
      </div>

      {cover.mode === 'upload' ? (
        <div className="in-cover-up">
          {cover.src ? <img src={cover.src} alt="" className="in-cover-img" /> : <div className="in-pic-empty wide">No cover yet</div>}
          {fileBtn('finished', cover.src ? 'Replace the cover' : 'Choose the cover', { max: 2400 })}
          <p className="in-help">16:9, ideally 2400 × 1350, made with the Vernacular Editorial Imagery system. No article title in the picture.</p>
        </div>
      ) : (<>
        <div className="in-cover-svg" aria-label="Cover preview" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="in-help">The audience sets the colour and shape: {AUDIENCE.find(([k]) => k === doc.audience)?.[1] || 'Brands'}. Change it under Details and search. The pictures are made when you stop editing.</p>

        <fieldset className="in-comps">
          <legend>Composition</legend>
          {COMPOSITIONS.map(([k, label, hint]) => (
            <label key={k} className={`in-comp${comp === k ? ' on' : ''}`}>
              <input type="radio" name="comp" value={k} checked={comp === k} onChange={() => setSpec({ comp: k })} />
              <b>{label}</b><small>{hint}</small>
            </label>
          ))}
        </fieldset>

        {GROUNDS[comp]?.length > 1 && (
          <div className="in-seg" role="group" aria-label="Ground">
            {GROUNDS[comp].map((g) => <button key={g} type="button" aria-pressed={(spec.ground || GROUNDS[comp][0]) === g} onClick={() => setSpec({ ground: g })}>{g === 'black' ? 'Black ground' : 'Alabaster ground'}</button>)}
          </div>
        )}

        {(comp === 'scene' || comp === 'feed') && (
          <div className="in-make">
            <h4>{comp === 'scene' ? 'The illustration' : 'The person'}</h4>
            <ol className="in-steps">
              <li><Field label="Describe the moment" hint="Who is there, what they are doing">
                <Txt rich={false} rows={2} value={moment} onChange={setMoment} placeholder={comp === 'scene' ? 'A brand manager juggling three buzzing phones at her desk' : 'A young creator holding her phone, smiling'} /></Field></li>
              <li><button type="button" className="tm-btn" onClick={copyPrompt}>{copied ? 'Copied' : 'Copy the prompt for Claude'}</button>
                <span className="in-help"> Paste it into Claude with Figma. It uses the {doc.audience || 'brands'} accent, <span className="in-sw" style={{ background: accent }} /> {accent}.</span></li>
              <li>{fileBtn(comp === 'scene' ? 'art' : 'person', (comp === 'scene' ? spec.art : spec.person) ? 'Replace the PNG' : 'Upload the PNG', { keepPng: true, max: 1800 })}
                <span className="in-help"> A transparent PNG. Check every hand and face first.</span></li>
            </ol>
          </div>
        )}
        {comp === 'scene' && spec.art && (
          <div className="in-grid">
            <Field label="Size"><input type="range" min="0.6" max="1.3" step="0.05" value={spec.artScale || 1} onChange={(e) => setSpec({ artScale: Number(e.target.value) })} /></Field>
            <Field label="Left to right"><input type="range" min="160" max="700" step="10" value={spec.artX ?? 380} onChange={(e) => setSpec({ artX: Number(e.target.value) })} /></Field>
          </div>
        )}
        {comp === 'feed' && (
          <div className="in-make">
            <h4>The posts <i>up to three, under 25 characters each</i></h4>
            {[0, 1, 2].map((i) => {
              const p = (spec.posts || [])[i] || {};
              const setP = (q) => { const ps = [...(spec.posts || [])]; ps[i] = { ...p, ...q }; setSpec({ posts: ps }); };
              return (
                <div key={i} className="in-post">
                  <input value={p.title || ''} onChange={(e) => setP({ title: e.target.value })} maxLength={30} placeholder={['How we roast on Mondays', 'Meet Mama Tee', '50% off today only'][i]} aria-label={`Post ${i + 1} title`} />
                  <input value={p.meta || ''} onChange={(e) => setP({ meta: e.target.value })} maxLength={30} placeholder={['412 saves', '1.2k shares', 'Ended yesterday'][i]} aria-label={`Post ${i + 1} detail`} />
                  <label className="iv-check"><input type="checkbox" checked={!!p.faded} onChange={(e) => setP({ faded: e.target.checked })} /> The one the article argues against</label>
                </div>
              );
            })}
          </div>
        )}
        {comp === 'object' && (
          <div className="in-objects" role="group" aria-label="Object">
            {Object.entries(OBJECT_NAMES).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={(spec.illo || STARTER[doc.audience] || 'megaphone') === k} onClick={() => setSpec({ illo: k })} title={l}>
                <span dangerouslySetInnerHTML={{ __html: objectSvg(k, accent) }} /><small>{l}</small>
              </button>
            ))}
          </div>
        )}
        {comp === 'spotlight' && (
          <div className="in-make">
            <h4>The photo <i>real Vernacular work only: our shoots, our people, our clients' campaigns</i></h4>
            {fileBtn('photo', spec.photo ? 'Replace the photo' : 'Upload the photo', { max: 1800 })}
            <div className="in-seg" role="group" aria-label="Keep in view">
              {[['xMidYMin', 'Keep the top'], ['xMidYMid', 'Centre'], ['xMidYMax', 'Keep the bottom']].map(([v, l]) => <button key={v} type="button" aria-pressed={(spec.pos || 'xMidYMid') === v} onClick={() => setSpec({ pos: v })}>{l}</button>)}
            </div>
          </div>
        )}
        {comp === 'statement' && (
          <Field label="The line" hint={`Five words or fewer, never the title. ${(spec.phrase || '').trim().split(/\s+/).filter(Boolean).length} words`}>
            <input value={spec.phrase || ''} onChange={(e) => setSpec({ phrase: e.target.value })} maxLength={60} placeholder="Reach is rented. Belief is earned." />
          </Field>
        )}
        {comp === 'measure' && (
          <div className="in-grid">
            <Field label="The figure"><input value={spec.figure || ''} onChange={(e) => setSpec({ figure: e.target.value })} maxLength={8} placeholder="60%" /></Field>
            <Field label="What it means" hint="A short caption"><input value={spec.caption || ''} onChange={(e) => setSpec({ caption: e.target.value })} maxLength={34} placeholder="of content should build trust" /></Field>
          </div>
        )}
        {comp === 'chorus' && (
          <div className="in-make">
            <h4>Photos in the lit pieces <i>optional, up to three real photos</i></h4>
            <div className="in-row">{[0, 1, 2].map((i) => fileBtn(`photos${i}`, (spec.photos || [])[i] ? `Replace photo ${i + 1}` : `Photo ${i + 1}`, { max: 900 }))}</div>
          </div>
        )}
      </>)}

      {err && <p className="tm-error">{err}</p>}
      <Field label="Alt text" hint="What the cover shows, not the title. Needed to publish">
        <Txt rich={false} value={cover.alt} onChange={(v) => setCover({ alt: v })} placeholder="A megaphone standing on an orange staircase" maxLength={300} />
      </Field>
    </div>
  );
}

// ── Details and search ──────────────────────────────────────────────────────────────────────
function Details({ doc, set, change, slug, setSlug, live, slugErr }) {
  const len = (s) => (s || '').length;
  const auto = readingMinutes({ ...doc, minutes: 0 });
  return (
    <div className="in-details">
      <fieldset className="in-aud-pick">
        <legend>Who it's for</legend>
        {AUDIENCE.map(([k, l]) => (
          <label key={k} className={doc.audience === k ? 'on' : ''} data-aud={k}>
            <input type="radio" name="aud" checked={doc.audience === k} onChange={() => set('audience')(k)} /> {l}
          </label>
        ))}
      </fieldset>
      <div className="in-grid">
        <Field label="Type of piece" hint="Shown before the reading time">
          <input list="in-kinds" value={doc.kind || ''} onChange={(e) => set('kind')(e.target.value)} maxLength={40} placeholder="Creator playbook" />
          <datalist id="in-kinds">{KINDS.map((k) => <option key={k} value={k} />)}</datalist>
        </Field>
        <Field label="Reading time" hint={`Worked out: ${auto} min`}>
          <input type="number" min="1" max="60" value={doc.minutes || ''} onChange={(e) => set('minutes')(e.target.value ? Number(e.target.value) : undefined)} placeholder={`${auto}`} />
        </Field>
      </div>
      <div className="in-grid">
        <Field label="Author"><input value={doc.author?.name || ''} onChange={(e) => change((d) => ({ ...d, author: { ...d.author, name: e.target.value } }))} maxLength={80} /></Field>
        <Field label="Their role" hint="Shown as “Role, Vernacular”"><input value={doc.author?.role || ''} onChange={(e) => change((d) => ({ ...d, author: { ...d.author, role: e.target.value } }))} maxLength={60} placeholder="Copywriter" /></Field>
      </div>

      <h4 className="in-sub">Google and link previews</h4>
      <Field label="Title in Google" hint={`${len(doc.title)} of about 60 characters. Leave blank to use the headline`}>
        <input value={doc.title || ''} onChange={(e) => set('title')(e.target.value)} maxLength={90} placeholder={doc.headline} />
      </Field>
      <Field label="Description" hint={`${len(doc.description)} of about 155 characters. Needed to publish`}>
        <textarea rows={3} value={doc.description || ''} onChange={(e) => set('description')(e.target.value)} maxLength={220} placeholder="What a reader gets from this, in one or two sentences." />
      </Field>
      <Field label="Web address" hint={live ? "Fixed: the article is live, and people may have the link" : 'Follows the headline until you change it'}>
        <div className="in-slug"><span>vernacularltd.com/insights/</span>
          <input value={slug} disabled={live} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').slice(0, 90))} /></div>
      </Field>
      {slugErr && <p className="tm-error">{slugErr}</p>}
      <div className="in-serp" aria-label="How it may look in Google">
        <small>vernacularltd.com › insights › {slug}</small>
        <b>{(doc.title || doc.headline || 'Your headline').replace(/\*+/g, '')}</b>
        <span>{doc.description || 'Your description appears here.'}</span>
      </div>
    </div>
  );
}

function History({ art, events }) {
  const words = { review: 'sent it for review', changes: 'asked for changes', approved: 'approved it', draft: 'took it back to edit', published: 'published it', updated: 'published changes', unpublished: 'took it off the site' };
  return (
    <div className="in-history">
      <ol>
        <li><b>{who(art.created_by)}</b> started it <small>{fmtDate(art.created_at)}</small></li>
        {events.map((e) => (
          <li key={e.id}><b>{who(e.actor)}</b> {words[e.action] || e.action} <small>{fmtDate(e.at)}</small>{e.note && <p>{e.note}</p>}</li>
        ))}
      </ol>
      <p className="in-help">The private preview link stays the same for this article. Anyone with it can read the latest draft.</p>
    </div>
  );
}

// ── The preview: the real article page in a frame, updated as you type ──────────────────────
function LivePreview({ doc, slug }) {
  const frame = useRef(null);
  const box = useRef(null);
  const [ready, setReady] = useState(false);
  const [device, setDevice] = useState('desktop');
  const [w, setW] = useState(600);
  // a cover being built shows straight away, before its pictures are made
  const shown = () => (doc.cover?.mode === 'build' && doc.cover.drawn !== specKey(doc)
    ? { ...doc, cover: { ...doc.cover, src: `data:image/svg+xml,${encodeURIComponent(previewSvg(doc))}` } } : doc);
  const send = () => frame.current?.contentWindow?.postMessage({ type: 'vn-preview', doc: shown(), slug }, window.location.origin);
  useEffect(() => {
    const on = (e) => { if (e.origin === window.location.origin && e.data?.type === 'vn-preview-ready' && e.source === frame.current?.contentWindow) { setReady(true); send(); } };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!ready) return undefined; const t = setTimeout(send, 120); return () => clearTimeout(t); }, [doc, slug, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const vw = device === 'phone' ? 390 : 1280;
  const scale = Math.min(1, w / vw);
  return (
    <aside className="in-preview" aria-label="Preview">
      <div className="in-preview-bar">
        <div className="in-seg" role="group" aria-label="Preview size">
          <button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>Desktop</button>
          <button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')}>Phone</button>
        </div>
        <span className="in-help">Updates as you type</span>
      </div>
      <div className="in-frame-box" ref={box}>
        <iframe ref={frame} title="Article preview" src="/insights/preview/live"
          style={{ width: vw, height: `calc((100dvh - 150px) / ${scale})`, transform: `scale(${scale})` }} />
      </div>
    </aside>
  );
}
