import { useEffect, useRef, useState } from 'react';
import LinkPage, { SOCIALS, COLOURS, audienceColour, safeUrl } from '../links/LinkPage.jsx';
import LinkStats from './LinkStats.jsx';
import './links-desk.css';

// Content, Links: the manager edits vernacularltd.com/links here. Edits save as they type;
// nothing reaches the live page until they press Publish changes.

const PAGE = 'https://www.vernacularltd.com/links';
const newId = () => Math.random().toString(36).slice(2, 10);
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

// what someone typed, made into an address the page accepts: "site.com/x" gets https://, an email gets mailto:
function tidyUrl(v) {
  const s = String(v || '').trim();
  if (!s || safeUrl(s)) return s;
  if (/^[^\s@/]+@[^\s@]+\.[^\s@]+$/.test(s)) return `mailto:${s}`;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s)) return `https://${s}`;
  return s;
}
const badUrl = (u) => !!String(u || '').trim() && !safeUrl(u);

export default function Links({ api, menuButton, switcher }) {
  const [row, setRow] = useState(null);
  const [doc, setDoc] = useState(null);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState('saved'); // saved | waiting | saving | failed
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [drag, setDrag] = useState(null); // { from, to } while an item is being dragged
  const [tab, setTab] = useState(() => (new URLSearchParams(window.location.search).get('tab') === 'stats' ? 'stats' : 'edit'));
  const timer = useRef(null);
  const latest = useRef(null);

  useEffect(() => {
    api.links.get().then((r) => { setRow(r); setDoc(r.doc || {}); })
      .catch((e) => setErr(/permission|denied/i.test(e.message) ? "You don't have access to the links page. Ask an admin to tick Edits links for you under Team access." : `The links page couldn't load: ${e.message}`));
  }, [api]);

  // save a moment after typing stops
  const change = (next) => {
    setDoc(next);
    latest.current = next;
    setSaving('waiting');
    setNote('');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setSaving('saving');
      api.links.save(latest.current).then((r) => { setRow(r); setSaving(same(latest.current, r.doc) ? 'saved' : 'waiting'); })
        .catch(() => setSaving('failed'));
    }, 900);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!doc) {
    return (
      <main className="tm-main tm-padded">
        <header className="tm-head">{menuButton}<h1>Links</h1></header>
        {switcher}
        {err ? <p className="tm-error" role="alert">{err}</p> : <p className="tm-empty">Opening the links page…</p>}
      </main>
    );
  }

  const items = doc.items || [];
  const socials = doc.socials || [];
  const set = (patch) => change({ ...doc, ...patch });
  const setItem = (i, patch) => set({ items: items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  const move = (list, key, i, by) => {
    const next = [...list];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x);
    set({ [key]: next });
  };
  const drop = (list, key, i) => set({ [key]: list.filter((_, j) => j !== i) });
  // a heading moves with the links under it (down to the next heading); a link moves on its own
  const blockOf = (i) => {
    if (items[i]?.type !== 'heading') return [i, i + 1];
    let end = i + 1;
    while (end < items.length && items[end].type !== 'heading') end++;
    return [i, end];
  };
  // put item i (and its links, if it's a heading) before position `to` of the list as it is now
  const moveTo = (i, to) => {
    const [a, b] = blockOf(i);
    if (to >= a && to <= b) return;
    const next = [...items];
    const part = next.splice(a, b - a);
    next.splice(to > a ? to - (b - a) : to, 0, ...part);
    set({ items: next });
  };
  // a heading jumps over the whole group above or below it; a link moves one place
  const step = (i, by) => {
    if (items[i].type !== 'heading') return move(items, 'items', i, by);
    const [a, b] = blockOf(i);
    if (by < 0) {
      let to = a - 1;
      while (to > 0 && items[to].type !== 'heading') to--;
      return moveTo(i, Math.max(0, to));
    }
    if (b >= items.length) return undefined;
    return moveTo(i, blockOf(b)[1]);
  };
  const groupOf = (i) => { for (let j = i; j >= 0; j--) if (items[j].type === 'heading') return j; return -1; };
  const setSocial = (i, patch) => set({ socials: socials.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  const problems = [
    ...items.filter((it) => it.type === 'link' && !it.hidden && badUrl(it.url)).map((it) => `"${it.title || 'Untitled link'}" needs a full address`),
    ...items.filter((it) => it.type === 'link' && !it.hidden && it.title?.trim() && !it.url?.trim()).map((it) => `"${it.title}" has no address`),
    ...socials.filter((s) => badUrl(s.url)).map((s) => `${SOCIALS[s.kind]?.label || 'A profile'} needs a full address`),
  ];
  const changed = !same(doc, row.live);
  const live = !!row.live;

  const publish = async () => {
    setBusy(true); setNote('');
    clearTimeout(timer.current);
    try {
      const r = await api.links.publish(doc);
      setRow(r); setSaving('saved');
      setNote('Published. The live page has your changes now.');
    } catch (e) { setNote(`Couldn't publish: ${e.message}`); }
    setBusy(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(PAGE); setNote('Link copied. Paste it into your bios.'); } catch { setNote(PAGE); }
  };

  const saveWord = { saved: 'Saved', waiting: 'Editing…', saving: 'Saving…', failed: "Couldn't save. Check your connection." }[saving];
  const stateWord = !live ? 'Not published yet' : changed ? 'Changes not live yet' : 'Live';

  return (
    <main className="tm-main tm-padded lk-desk">
      <header className="tm-head">
        {menuButton}
        <h1>Links</h1>
        <span className="tm-count" aria-live="polite">{saveWord}</span>
        <div className="tm-head-actions">
          <button type="button" className="tm-btn" onClick={copy}>Copy page link</button>
          <a className="tm-btn" href="/links" target="_blank" rel="noreferrer">View live page</a>
          <button type="button" className="tm-btn tm-btn-dark" onClick={publish} disabled={busy || !changed || problems.length > 0 || saving === 'failed'}>
            {busy ? 'Publishing…' : 'Publish changes'}
          </button>
        </div>
      </header>
      {switcher}

      <div className="lk-desk-tabs" role="tablist" aria-label="Links page">
        <button type="button" role="tab" aria-selected={tab === 'edit'} className={tab === 'edit' ? 'on' : ''} onClick={() => setTab('edit')}>Edit page</button>
        <button type="button" role="tab" aria-selected={tab === 'stats'} className={tab === 'stats' ? 'on' : ''} onClick={() => setTab('stats')}>Stats</button>
      </div>

      {tab === 'stats' ? <LinkStats api={api} /> : <>
      <div className="lk-desk-state">
        <span className={`tm-status ${changed || !live ? 'a-review' : 'a-live'}`}>{stateWord}</span>
        <span className="lk-desk-meta">
          {row.published_at ? `Last published ${ago(row.published_at)}${row.published_by ? ` by ${who(row.published_by)}` : ''}.` : ''}
          {changed && live ? ' Your edits are saved here; publish to put them on the live page.' : ''}
        </span>
        {note && <span className="lk-desk-note" role="status">{note}</span>}
      </div>
      {problems.length > 0 && (
        <div className="tm-error lk-desk-problems" role="alert">
          Fix these to publish: {problems.join('; ')}.
        </div>
      )}

      <div className="lk-desk-grid">
        <div className="lk-desk-form">
          <section>
            <h2>About</h2>
            <label className="fx-field">
              <span>Line under the logo<i>{(doc.bio || '').length}/200</i></span>
              <textarea rows={3} maxLength={200} value={doc.bio || ''} onChange={(e) => set({ bio: e.target.value })} placeholder="What Vernacular does, in a sentence or two." />
            </label>
          </section>

          <section>
            <h2>Social profiles</h2>
            <p className="lk-desk-help">Shown as icons under the line, in this order.</p>
            <ol className="lk-desk-list">
              {socials.map((s, i) => (
                <li key={i} className="lk-desk-social">
                  <label className="fx-field"><span>Profile</span>
                    <select value={s.kind} onChange={(e) => setSocial(i, { kind: e.target.value })}>
                      {Object.entries(SOCIALS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  </label>
                  <label className={`fx-field${badUrl(s.url) ? ' bad' : ''}`}><span>Address</span>
                    <input value={s.url || ''} onChange={(e) => setSocial(i, { url: e.target.value })} onBlur={(e) => setSocial(i, { url: tidyUrl(e.target.value) })}
                      placeholder="https://www.instagram.com/…" inputMode="url" aria-invalid={badUrl(s.url) || undefined} />
                  </label>
                  <Order i={i} n={socials.length} what={SOCIALS[s.kind]?.label || 'profile'}
                    onMove={(by) => move(socials, 'socials', i, by)} onRemove={() => drop(socials, 'socials', i)} />
                </li>
              ))}
            </ol>
            <button type="button" className="tm-btn" onClick={() => set({ socials: [...socials, { kind: Object.keys(SOCIALS).find((k) => !socials.some((s) => s.kind === k)) || 'website', url: '' }] })}>Add a profile</button>
          </section>

          <section>
            <h2>Links</h2>
            <p className="lk-desk-help">Top to bottom, as they appear. A heading starts a group: the links under it move with it. Drag the handle to rearrange.</p>
            <ol className="lk-desk-list">
              {items.map((it, i) => (
                <li key={it.id}
                  className={`lk-desk-item ${it.type}${it.hidden ? ' off' : ''}${it.type === 'link' && groupOf(i) >= 0 ? ' in-group' : ''}${drag && drag.from === i ? ' dragging' : ''}${drag && drag.to === i ? ' drop-before' : ''}${drag && drag.to === items.length && i === items.length - 1 ? ' drop-after' : ''}`}
                  onDragOver={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    const box = e.currentTarget.getBoundingClientRect();
                    const to = e.clientY > box.top + box.height / 2 ? i + 1 : i;
                    if (to !== drag.to) setDrag({ ...drag, to });
                  }}
                  onDrop={(e) => { e.preventDefault(); if (drag) moveTo(drag.from, drag.to); setDrag(null); }}>
                  <button type="button" className="lk-desk-handle" draggable aria-label={`Drag to move ${it.title || (it.type === 'heading' ? 'this heading' : 'this link')}`} title="Drag to move"
                    onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', it.id); e.dataTransfer.setDragImage(e.currentTarget.closest('li'), 20, 20); setDrag({ from: i, to: i }); }}
                    onDragEnd={() => setDrag(null)}>
                    <svg width="12" height="18" viewBox="0 0 12 18" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.6" /><circle cx="9" cy="3" r="1.6" /><circle cx="3" cy="9" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="3" cy="15" r="1.6" /><circle cx="9" cy="15" r="1.6" /></g></svg>
                  </button>
                  {it.type === 'heading' ? (
                    <label className="fx-field"><span>Heading{blockOf(i)[1] - i > 1 ? <i>{`${blockOf(i)[1] - i - 1} link${blockOf(i)[1] - i - 1 === 1 ? '' : 's'} under it`}</i> : <i>No links under it yet</i>}</span>
                      <input value={it.title || ''} maxLength={60} onChange={(e) => setItem(i, { title: e.target.value })} placeholder="Work with Vernacular" />
                    </label>
                  ) : (
                    <div className="lk-desk-fields">
                      <label className="fx-field"><span>Text</span>
                        <input value={it.title || ''} maxLength={90} onChange={(e) => setItem(i, { title: e.target.value })} placeholder="Looking for an execution partner?" />
                      </label>
                      <label className="fx-field"><span>Smaller line under it<i>Optional</i></span>
                        <input value={it.note || ''} maxLength={60} onChange={(e) => setItem(i, { note: e.target.value })} placeholder="Let's talk" />
                      </label>
                      <label className={`fx-field${badUrl(it.url) ? ' bad' : ''}`}><span>Goes to</span>
                        <input value={it.url || ''} onChange={(e) => setItem(i, { url: e.target.value })} onBlur={(e) => setItem(i, { url: tidyUrl(e.target.value) })}
                          placeholder="https://… or /for-brands" inputMode="url" aria-invalid={badUrl(it.url) || undefined} />
                        {badUrl(it.url) && <small className="lk-desk-bad">Use a full address starting with https://, or a page on the site like /contact.</small>}
                      </label>
                      <label className="fx-field"><span>Colour</span>
                        <select value={it.colour || ''} onChange={(e) => setItem(i, { colour: e.target.value || undefined })}>
                          <option value="">{audienceColour(it.url) ? `Automatic: ${COLOURS[audienceColour(it.url)].toLowerCase()}` : 'Automatic'}</option>
                          {Object.entries(COLOURS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      </label>
                      <div className="lk-desk-checks">
                        <label><input type="checkbox" className="tm-tick" checked={!!it.featured} onChange={(e) => setItem(i, { featured: e.target.checked })} /> Show as a block</label>
                        <label><input type="checkbox" className="tm-tick" checked={!!it.hidden} onChange={(e) => setItem(i, { hidden: e.target.checked })} /> Hide from the page</label>
                      </div>
                    </div>
                  )}
                  <Order i={i} n={items.length} what={it.title || (it.type === 'heading' ? 'heading' : 'link')}
                    last={it.type === 'heading' ? blockOf(i)[1] >= items.length : i === items.length - 1}
                    group={it.type === 'heading'} onMove={(by) => step(i, by)} onRemove={() => drop(items, 'items', i)} />
                </li>
              ))}
            </ol>
            {!items.length && <p className="tm-empty">No links yet. Add the first one.</p>}
            <div className="in-row">
              <button type="button" className="tm-btn tm-btn-dark" onClick={() => set({ items: [...items, { id: newId(), type: 'link', title: '', note: '', url: '', hidden: false, featured: false }] })}>Add a link</button>
              <button type="button" className="tm-btn" onClick={() => set({ items: [...items, { id: newId(), type: 'heading', title: '' }] })}>Add a heading</button>
            </div>
          </section>
        </div>

        <aside className="lk-desk-preview" aria-label="Preview of the links page">
          <h2>Preview</h2>
          <div className="lk-desk-phone" onClickCapture={(e) => { if (e.target.closest('a')) e.preventDefault(); }}>
            <LinkPage doc={doc} preview />
          </div>
          <p className="lk-desk-help">{PAGE.replace('https://www.', '')}</p>
        </aside>
      </div>
      </>}
    </main>
  );
}

function Order({ i, n, what, onMove, onRemove, last, group }) {
  const up = group ? `Move ${what} and its links up` : `Move ${what} up`;
  const down = group ? `Move ${what} and its links down` : `Move ${what} down`;
  return (
    <div className="lk-desk-order">
      <button type="button" className="tm-btn" onClick={() => onMove(-1)} disabled={i === 0} aria-label={up} title={group ? 'Move the group up' : 'Move up'}>↑</button>
      <button type="button" className="tm-btn" onClick={() => onMove(1)} disabled={last ?? i === n - 1} aria-label={down} title={group ? 'Move the group down' : 'Move down'}>↓</button>
      <button type="button" className="tm-btn lk-desk-remove" onClick={onRemove} aria-label={`Remove ${what}`}>Remove</button>
    </div>
  );
}
